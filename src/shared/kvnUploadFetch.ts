/**
 * A `fetch` that reports how much of the body has been sent, which the real one
 * cannot do. Used by shared/api's authenticatedFetch when a request asks for
 * `onUploadProgress`, so uploads keep its handling of tokens and sign-in.
 */
export function kvnUploadFetch(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: BodyInit | null },
  onUploadProgress: (percent: number) => void,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method ?? 'POST', url);
    for (const [name, value] of Object.entries(options.headers ?? {})) xhr.setRequestHeader(name, value);

    let lastPercent = -1;
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total === 0) return;
      const percent = Math.round((event.loaded / event.total) * 100);
      if (percent === lastPercent) return;
      lastPercent = percent;
      onUploadProgress(percent);
    };
    xhr.onload = () => {
      const headers = new Headers();
      for (const line of xhr.getAllResponseHeaders().trim().split(/[\r\n]+/)) {
        const colon = line.indexOf(':');
        if (colon > 0) headers.append(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
      }
      resolve(new Response(xhr.responseText || null, { status: xhr.status, statusText: xhr.statusText, headers }));
    };
    xhr.onerror = () => reject(new TypeError('Upload failed'));
    xhr.onabort = () => reject(new TypeError('Upload cancelled'));
    xhr.send(options.body as XMLHttpRequestBodyInit | null | undefined);
  });
}
