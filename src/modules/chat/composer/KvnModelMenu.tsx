import { memo, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';

import type { ProviderModelOption } from '@/shared/types';
import { DEFAULT_EFFORT_VALUE } from '@/shared/constants';
import { cn } from '@/shared/utils';
import { useComposerMenuAnchor } from '@/modules/chat/hooks/useComposerMenuAnchor';
import { formatAnsweringModelLabel } from '@/modules/chat/utils/modelLabel';
import {
  ComposerMenuHeading,
  ComposerMenuItem,
  ComposerMenuSeparator,
  ComposerMenuSurface,
} from '@/modules/chat/composer/ComposerMenuPrimitives';

type KvnModelMenuProps = {
  effort: string;
  /** Effort values the active provider/model actually accepts; empty hides that part. */
  effortOptions: NonNullable<ProviderModelOption['effort']>['values'];
  onSelectEffort: (effort: string) => void;
  model: string;
  /** Model catalog for the active provider; empty hides the model list. */
  modelOptions: ProviderModelOption[];
  onSelectModel: (model: string) => void;
  modelsLoading: boolean;
};

/** Listed first when the provider has them (Claude); the rest sits under "Other models". */
const MAIN_MODELS = ['claude-opus-5-6', 'claude-fable-5-2', 'claude-sonnet-5-5'];

/**
 * Rendered by chat's ChatComposer as one "Opus 5.6 High" button whose menu picks
 * the model and the reasoning effort of the next turn. Used instead of
 * upstream's ComposerModelMenu, which stays untouched next to it.
 */
function KvnModelMenu({
  effort,
  effortOptions,
  onSelectEffort,
  model,
  modelOptions,
  onSelectModel,
  modelsLoading,
}: KvnModelMenuProps) {
  const { t } = useTranslation('chat');
  // Whether the menu is showing.
  const [isOpen, setIsOpen] = useState(false);
  // Whether the less used models are unfolded; folded again on each opening.
  const [showOthers, setShowOthers] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const { triggerRef, menuRef, anchor, updateAnchor } = useComposerMenuAnchor(isOpen, close);

  const hasModels = modelOptions.length > 0 || modelsLoading;
  const hasEffort = effortOptions.length > 0;
  if (!hasModels && !hasEffort) return null;

  const defaultEffortLabel = t('composer.effortDefault', { defaultValue: 'Default' });
  const effortLabel = effort === DEFAULT_EFFORT_VALUE ? defaultEffortLabel : effort;
  // A model saved before the catalog listed exact versions (e.g. `opus`) still reads as its family.
  const modelLabel = modelOptions.find((option) => option.value === model)?.label
    || formatAnsweringModelLabel(model)
    || model;
  const mainModels = MAIN_MODELS.flatMap((value) => modelOptions.filter((option) => option.value === value));
  const listedModels = mainModels.length >= 2 ? mainModels : modelOptions;
  const otherModels = modelOptions.filter((option) => !listedModels.includes(option));
  const menuLabel = t('composer.modelPicker', { defaultValue: 'Select model' });

  const renderModel = (option: ProviderModelOption) => (
    <ComposerMenuItem
      key={option.value}
      label={option.label || option.value}
      isSelected={option.value === model}
      onSelect={() => {
        if (option.value !== model) onSelectModel(option.value);
        close();
      }}
    />
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          updateAnchor();
          setShowOthers(!listedModels.some((option) => option.value === model));
          setIsOpen((current) => !current);
        }}
        className="flex h-8 min-w-0 items-center gap-1.5 rounded-lg border px-2 text-[13px] transition-colors"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`${menuLabel}: ${modelLabel}${hasEffort ? `, ${effortLabel}` : ''}`}
        title={menuLabel}
      >
        <span className="truncate font-semibold text-foreground">{modelLabel}</span>
        {hasEffort && <span className="hidden shrink-0 capitalize sm:inline">{effortLabel}</span>}
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>

      {isOpen && anchor && createPortal(
        <ComposerMenuSurface anchor={anchor} menuRef={menuRef} ariaLabel={menuLabel}>
          <div className="w-64 max-w-full">
            {hasModels && (
              <>
                <ComposerMenuHeading>{t('composer.model', { defaultValue: 'Model' })}</ComposerMenuHeading>
                {modelOptions.length === 0 && (
                  <p className="px-2.5 py-1.5 text-sm text-muted-foreground">
                    {t('composer.loadingModels', { defaultValue: 'Loading models…' })}
                  </p>
                )}
                {listedModels.map(renderModel)}
              </>
            )}
            {hasEffort && (
              <>
                {hasModels && <ComposerMenuSeparator />}
                <ComposerMenuHeading>{t('composer.reasoning', { defaultValue: 'Reasoning' })}</ComposerMenuHeading>
                <div className="flex flex-wrap gap-1 px-1.5 pb-1.5">
                  {[{ value: DEFAULT_EFFORT_VALUE, description: undefined }, ...effortOptions].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={option.value === effort}
                      title={option.description}
                      onClick={() => {
                        onSelectEffort(option.value);
                        close();
                      }}
                      className={cn(
                        'h-8 rounded-lg px-2.5 text-[13px] capitalize transition-colors',
                        option.value === effort
                          ? 'bg-primary font-medium text-primary-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {option.value === DEFAULT_EFFORT_VALUE ? defaultEffortLabel : option.value}
                    </button>
                  ))}
                </div>
              </>
            )}
            {otherModels.length > 0 && (
              <>
                <ComposerMenuSeparator />
                <button
                  type="button"
                  aria-expanded={showOthers}
                  onClick={() => setShowOthers((current) => !current)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {t('composer.otherModels', { defaultValue: 'Other models' })}
                  <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showOthers && 'rotate-180')} />
                </button>
                {showOthers && otherModels.map(renderModel)}
              </>
            )}
          </div>
        </ComposerMenuSurface>,
        document.body,
      )}
    </>
  );
}

/** Memoized: the composer re-renders on every keystroke and none of this menu's props change while typing. */
export default memo(KvnModelMenu);
