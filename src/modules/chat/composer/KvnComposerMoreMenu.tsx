import { useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Ellipsis, Eraser, SquareSlash, X } from 'lucide-react';

import { useComposerMenuAnchor } from '@/modules/chat/hooks/useComposerMenuAnchor';
import { ComposerMenuItem, ComposerMenuSurface } from '@/modules/chat/composer/ComposerMenuPrimitives';
import { PromptInputButton } from '@/modules/chat/composer/PromptInput';

type KvnComposerMoreMenuProps = {
  onShowCommands: () => void;
  /** Absent when the session cannot be cleared. */
  onClearContext?: () => void;
  /** A running turn is still writing to the context being cleared. */
  isClearContextDisabled: boolean;
  /** Absent while the box is empty. */
  onClearInput?: () => void;
};

/**
 * Rendered by chat's ChatComposer: the "…" menu with the actions that are not
 * needed on every message (commands, clear context, clear input).
 */
export default function KvnComposerMoreMenu({
  onShowCommands,
  onClearContext,
  isClearContextDisabled,
  onClearInput,
}: KvnComposerMoreMenuProps) {
  const { t } = useTranslation('chat');
  // Whether the menu is showing.
  const [isOpen, setIsOpen] = useState(false);
  const close = useCallback(() => setIsOpen(false), []);
  const { triggerRef, menuRef, anchor, updateAnchor } = useComposerMenuAnchor(isOpen, close);
  const label = t('composer.moreActions', { defaultValue: 'More actions' });
  const run = (action: () => void) => () => {
    close();
    action();
  };

  return (
    <>
      <PromptInputButton
        ref={triggerRef}
        onClick={() => {
          updateAnchor();
          setIsOpen((current) => !current);
        }}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={label}
        title={label}
      >
        <Ellipsis />
      </PromptInputButton>

      {isOpen && anchor && createPortal(
        <ComposerMenuSurface anchor={anchor} menuRef={menuRef} ariaLabel={label}>
          <ComposerMenuItem
            role="menuitem"
            isSelected={false}
            icon={<SquareSlash className="h-4 w-4" />}
            label={t('input.showAllCommands')}
            onSelect={run(onShowCommands)}
          />
          {onClearContext && (
            <ComposerMenuItem
              role="menuitem"
              isSelected={false}
              disabled={isClearContextDisabled}
              icon={<Eraser className="h-4 w-4" />}
              label={t('misc.clearContext')}
              onSelect={run(onClearContext)}
            />
          )}
          {onClearInput && (
            <ComposerMenuItem
              role="menuitem"
              isSelected={false}
              icon={<X className="h-4 w-4" />}
              label={t('input.clearInput', { defaultValue: 'Clear input' })}
              onSelect={run(onClearInput)}
            />
          )}
        </ComposerMenuSurface>,
        document.body,
      )}
    </>
  );
}
