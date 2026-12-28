/** The schedules the form offers without writing cron; everything else is `custom`. */
export type ScheduleForm =
  | { kind: 'minutes'; every: number }
  | { kind: 'hourly' }
  | { kind: 'daily' | 'weekdays'; time: string }
  | { kind: 'weekly'; time: string; day: number }
  | { kind: 'custom'; cron: string };

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (value: string | number) => String(value).padStart(2, '0');

export function parseCron(cron: string): ScheduleForm {
  const trimmed = cron.trim();
  const everyMinutes = /^\*\/(\d{1,2}) \* \* \* \*$/.exec(trimmed);
  if (everyMinutes) return { kind: 'minutes', every: Number(everyMinutes[1]) };
  if (trimmed === '0 * * * *') return { kind: 'hourly' };
  const timed = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-6])$/.exec(trimmed);
  if (!timed) return { kind: 'custom', cron };
  const time = `${pad(timed[2])}:${pad(timed[1])}`;
  if (timed[3] === '*') return { kind: 'daily', time };
  if (timed[3] === '1-5') return { kind: 'weekdays', time };
  return { kind: 'weekly', time, day: Number(timed[3]) };
}

export function toCron(form: ScheduleForm): string {
  if (form.kind === 'custom') return form.cron;
  if (form.kind === 'minutes') return `*/${form.every} * * * *`;
  if (form.kind === 'hourly') return '0 * * * *';
  const [hour, minute] = form.time.split(':').map(Number);
  const day = form.kind === 'weekly' ? form.day : form.kind === 'weekdays' ? '1-5' : '*';
  return `${minute || 0} ${hour || 0} * * ${day}`;
}

export function describeCron(cron: string): string {
  const form = parseCron(cron);
  switch (form.kind) {
    case 'minutes': return `Every ${form.every} min`;
    case 'hourly': return 'Every hour';
    case 'daily': return `Every day at ${form.time}`;
    case 'weekdays': return `Weekdays at ${form.time}`;
    case 'weekly': return `${DAY_NAMES[form.day]}s at ${form.time}`;
    default: return `Cron ${form.cron}`;
  }
}

/** "in 3h", "2m ago"; exact enough for a card. */
export function relativeTime(at: number, now = Date.now()): string {
  const minutes = Math.round(Math.abs(at - now) / 60_000);
  if (minutes < 1) return at > now ? 'in a moment' : 'just now';
  const amount = minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`;
  return at > now ? `in ${amount}` : `${amount} ago`;
}
