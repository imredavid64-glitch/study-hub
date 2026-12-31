import { cn } from '../theme.js';
import { esc } from '../../core/util.js';
import { activateLayer } from '../a11y.js';
import { createIcons } from '../icons.js';

let modalSeq = 0;

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: HTMLElement | string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  showCloseButton?: boolean;
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
}

export function Modal({
  isOpen,
  onClose,
  title,
  description,
  children,
  size = 'md',
  showCloseButton = true,
  closeOnOverlayClick = true,
  closeOnEscape = true,
}: ModalProps): HTMLDivElement {
  const uid = ++modalSeq;
  const titleId = `modal-title-${uid}`;
  const descId = `modal-description-${uid}`;
  const modal = document.createElement('div');
  modal.className = cn(
    'fixed inset-0 z-[var(--zIndex-modal)] flex items-center justify-center p-4',
    'opacity-0 pointer-events-none transition-opacity duration-200',
    isOpen ? 'opacity-100 pointer-events-auto' : ''
  );

  modal.innerHTML = `
    <div class="absolute inset-0 bg-black/50 backdrop-blur-sm" data-modal-overlay></div>
    <div
      class="relative w-full max-h-[90vh] overflow-hidden rounded-2xl bg-[var(--color-card)] shadow-[var(--shadow-xl)]
        transform transition-all duration-200
        ${isOpen ? 'scale-100' : 'scale-95 opacity-0'}"
      role="dialog"
      aria-modal="true"
      ${title ? `aria-labelledby="${titleId}"` : 'aria-label="Dialog"'}
      ${description ? `aria-describedby="${descId}"` : ''}
      data-modal-content
    >
      ${title || showCloseButton ? `
        <div class="flex items-start justify-between p-5 border-b border-[var(--color-border)]">
          <div>
            ${title ? `<h2 id="${titleId}" class="text-lg font-semibold text-[var(--color-text)]">${esc(title)}</h2>` : ''}
            ${description ? `<p id="${descId}" class="mt-1 text-sm text-[var(--color-muted)]">${esc(description)}</p>` : ''}
          </div>
          ${showCloseButton ? `
            <button
              type="button"
              class="p-1 rounded-lg text-[var(--color-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-border)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              data-modal-close
              aria-label="Close modal"
            >
              <i data-lucide="x" class="w-5 h-5"></i>
            </button>
          ` : ''}
        </div>
      ` : ''}
      <div class="p-5 overflow-y-auto max-h-[calc(90vh-120px)]" data-modal-body></div>
    </div>
  `;

  const content = modal.querySelector('[data-modal-body]') as HTMLDivElement;
  if (typeof children === 'string') {
    content.innerHTML = children;
  } else {
    content.appendChild(children);
  }

  const overlay = modal.querySelector('[data-modal-overlay]') as HTMLDivElement;
  const closeBtn = modal.querySelector('[data-modal-close]') as HTMLButtonElement;

  if (closeOnOverlayClick) {
    overlay.addEventListener('click', onClose);
  }
  if (closeBtn) {
    closeBtn.addEventListener('click', onClose);
  }

  const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    full: 'max-w-[90vw]',
  };
  const contentEl = modal.querySelector('[data-modal-content]') as HTMLDivElement;
  contentEl.classList.add(sizeClasses[size]);

  // Focus trap, Escape (topmost layer only), scroll lock and focus return. The layer releases itself
  // when the modal is detached, so callers that close it with `container.innerHTML = ''` still clean up.
  if (isOpen) {
    activateLayer(contentEl, {
      onEscape: closeOnEscape ? onClose : undefined,
      onAttach: () => createIcons(),
    });
  }

  return modal;
}

export function AlertDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'danger',
}: {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'primary';
}): HTMLDivElement {
  return Modal({
    isOpen,
    onClose,
    title,
    description: message,
    size: 'sm',
    children: (() => {
      const footer = document.createElement('div');
      footer.className = 'flex justify-end gap-3 mt-6';
      const confirmBg = variant === 'primary' ? 'bg-[var(--color-accent)]' : 'bg-[var(--color-danger)]';
      // Cancel gets the initial focus so Enter/Space never confirms a destructive action by accident.
      footer.innerHTML = `
        <button type="button" class="px-4 py-2 text-sm font-medium rounded-lg bg-[var(--color-panel)] text-[var(--color-text)] border border-[var(--color-border)] hover:bg-[var(--color-border)] transition-colors" data-cancel data-autofocus>${esc(cancelText)}</button>
        <button type="button" class="px-4 py-2 text-sm font-medium rounded-lg ${confirmBg} text-white hover:brightness-95 transition-colors" data-confirm>${esc(confirmText)}</button>
      `;
      footer.querySelector('[data-cancel]')?.addEventListener('click', onClose);
      footer.querySelector('[data-confirm]')?.addEventListener('click', () => { onConfirm(); onClose(); });
      return footer;
    })(),
  });
}