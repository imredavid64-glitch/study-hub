import { cn } from '../theme.js';
import { esc } from '../../core/util.js';

const REQUIRED_MARK = ' <span class="text-[var(--color-danger)]" aria-hidden="true">*</span>';

/** Error text (announced when it appears) or helper text, linked to the control through aria-describedby. */
function fieldMessage(id: string, error?: string, helperText?: string): string {
  if (error) {
    return `<p id="${id}-error" role="alert" class="mt-1.5 text-sm text-[var(--color-danger)] flex items-center gap-1"><i data-lucide="alert-circle" class="w-3.5 h-3.5" aria-hidden="true"></i>${error}</p>`;
  }
  if (helperText) return `<p id="${id}-help" class="mt-1.5 text-sm text-[var(--color-muted)]">${helperText}</p>`;
  return '';
}

/** Shared a11y attributes for the control: invalid state and the id of the message that describes it. */
function fieldAria(id: string, error?: string, helperText?: string): string {
  const describedBy = error ? `${id}-error` : helperText ? `${id}-help` : '';
  return `${error ? 'aria-invalid="true"' : ''} ${describedBy ? `aria-describedby="${describedBy}"` : ''}`;
}

/**
 * Feature templates interpolate these helpers straight into HTML (`${Input({...})}`), which would
 * otherwise print "[object HTMLDivElement]". Make the element stringify to its markup.
 */
function withHtmlString(el: HTMLDivElement): HTMLDivElement {
  el.toString = () => el.outerHTML;
  return el;
}

export interface InputProps {
  label?: string;
  error?: string;
  helperText?: string;
  leftIcon?: string;
  rightIcon?: string;
  fullWidth?: boolean;
  className?: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  value?: string | number;
  type?: string;
  name?: string;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  onInput?: (e: Event) => void;
  onChange?: (e: Event) => void;
  onBlur?: (e: Event) => void;
  onFocus?: (e: Event) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

export function Input(props: InputProps): HTMLDivElement {
  const {
    label,
    error,
    helperText,
    leftIcon,
    rightIcon,
    fullWidth = true,
    className,
    id,
    disabled,
    required,
    placeholder,
    value,
    type = 'text',
    name,
    min,
    max,
    step,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
  } = props;

  const wrapper = document.createElement('div');
  wrapper.className = cn('w-full', fullWidth ? 'w-full' : '', className);

  const inputId = id || `input-${Math.random().toString(36).slice(2, 8)}`;

  let html = '';
  if (label) {
    html += `<label for="${inputId}" class="block text-sm font-medium text-[var(--color-text)] mb-1.5">${label}${required ? REQUIRED_MARK : ''}</label>`;
  }

  html += `
    <div class="relative">
      ${leftIcon ? `<div class="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)] pointer-events-none"><i data-lucide="${leftIcon}" class="w-5 h-5" aria-hidden="true"></i></div>` : ''}
      <input
        id="${inputId}"
        class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] placeholder-[var(--color-muted)]
          transition-colors duration-150
          focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-transparent
          disabled:opacity-50 disabled:cursor-not-allowed
          ${leftIcon ? 'pl-10' : ''} ${rightIcon ? 'pr-10' : ''}
          ${error ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger)]' : 'border-[var(--color-border)]'}
          px-4 py-2.5 text-sm"
        ${disabled ? 'disabled' : ''}
        ${required ? 'required' : ''}
        ${fieldAria(inputId, error, helperText)}
        ${placeholder ? `placeholder="${esc(placeholder)}"` : ''}
        ${value !== undefined ? `value="${esc(String(value))}"` : ''}
        type="${esc(type)}"
        ${name ? `name="${esc(name)}"` : ''}
        ${min !== undefined ? `min="${min}"` : ''}
        ${max !== undefined ? `max="${max}"` : ''}
        ${step !== undefined ? `step="${step}"` : ''}
      />
      ${rightIcon ? `<div class="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--color-muted)] pointer-events-none"><i data-lucide="${rightIcon}" class="w-5 h-5" aria-hidden="true"></i></div>` : ''}
    </div>
  `;

  html += fieldMessage(inputId, error, helperText);

  wrapper.innerHTML = html;
  const input =wrapper.querySelector('input') as HTMLInputElement;

  if (onInput) input.addEventListener('input', onInput);
  if (onChange) input.addEventListener('change', onChange);
  if (onBlur) input.addEventListener('blur', onBlur);
  if (onFocus) input.addEventListener('focus', onFocus);
  if (onKeyDown) input.addEventListener('keydown', onKeyDown);

  return withHtmlString(wrapper);
}

export interface TextareaProps extends Omit<InputProps, 'leftIcon' | 'rightIcon' | 'type'> {
  rows?: number;
}

export function Textarea(props: TextareaProps): HTMLDivElement {
  const {
    label,
    error,
    helperText,
    fullWidth = true,
    className,
    id,
    disabled,
    required,
    placeholder,
    value,
    name,
    rows = 4,
    onInput,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
  } = props;

  const wrapper = document.createElement('div');
  wrapper.className = cn('w-full', fullWidth ? 'w-full' : '', className);

  const inputId = id || `textarea-${Math.random().toString(36).slice(2, 8)}`;

  let html = '';
  if (label) {
    html += `<label for="${inputId}" class="block text-sm font-medium text-[var(--color-text)] mb-1.5">${label}${required ? REQUIRED_MARK : ''}</label>`;
  }

  html += `
    <textarea
      id="${inputId}"
      class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)] placeholder-[var(--color-muted)]
        transition-colors duration-150 resize-y min-h-[100px]
        focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-transparent
        disabled:opacity-50 disabled:cursor-not-allowed
        ${error ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger)]' : 'border-[var(--color-border)]'}
        px-4 py-3 text-sm"
      rows="${rows}"
      ${disabled ? 'disabled' : ''}
      ${required ? 'required' : ''}
      ${fieldAria(inputId, error, helperText)}
      ${placeholder ? `placeholder="${esc(placeholder)}"` : ''}
      ${name ? `name="${esc(name)}"` : ''}
    >${value !== undefined ? esc(String(value)) : ''}</textarea>
  `;

  html += fieldMessage(inputId, error, helperText);

  wrapper.innerHTML = html;
  const textarea =wrapper.querySelector('textarea') as HTMLTextAreaElement;

  if (onInput) textarea.addEventListener('input', onInput);
  if (onChange) textarea.addEventListener('change', onChange);
  if (onBlur) textarea.addEventListener('blur', onBlur);
  if (onFocus) textarea.addEventListener('focus', onFocus);
  if (onKeyDown) textarea.addEventListener('keydown', onKeyDown);

  return withHtmlString(wrapper);
}

export interface SelectProps extends Omit<InputProps, 'leftIcon' | 'rightIcon' | 'type'> {
  options: { value: string; label: string }[];
  placeholder?: string;
}

export function Select(props: SelectProps): HTMLDivElement {
  const {
    label,
    error,
    helperText,
    options,
    fullWidth = true,
    className,
    id,
    disabled,
    required,
    placeholder = 'Select...',
    value,
    name,
    onChange,
    onBlur,
    onFocus,
  } = props;

  const wrapper = document.createElement('div');
  wrapper.className = cn('w-full', fullWidth ? 'w-full' : '', className);

  const hasValue = value !== undefined && value !== '';
  const selectId = id || `select-${Math.random().toString(36).slice(2, 8)}`;

  let html = '';
  if (label) {
    html += `<label for="${selectId}" class="block text-sm font-medium text-[var(--color-text)] mb-1.5">${label}${required ? REQUIRED_MARK : ''}</label>`;
  }

  html += `
    <select
      id="${selectId}"
      class="w-full rounded-lg border bg-[var(--color-panel)] text-[var(--color-text)]
        transition-colors duration-150
        focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)] focus:border-transparent
        disabled:opacity-50 disabled:cursor-not-allowed
        ${error ? 'border-[var(--color-danger)] focus:ring-[var(--color-danger)]' : 'border-[var(--color-border)]'}
        px-4 py-2.5 text-sm"
      ${disabled ? 'disabled' : ''}
      ${required ? 'required' : ''}
      ${fieldAria(selectId, error, helperText)}
      ${name ? `name="${esc(name)}"` : ''}
    >
      <option value="" disabled ${hasValue ? '' : 'selected'}>${esc(placeholder)}</option>
      ${options.map(opt => `<option value="${esc(opt.value)}"${hasValue && String(value) === opt.value ? ' selected' : ''}>${esc(opt.label)}</option>`).join('')}
    </select>
  `;

  html += fieldMessage(selectId, error, helperText);

  wrapper.innerHTML = html;
  const select =wrapper.querySelector('select') as HTMLSelectElement;

  if (onChange) select.addEventListener('change', onChange);
  if (onBlur) select.addEventListener('blur', onBlur);
  if (onFocus) select.addEventListener('focus', onFocus);

  return withHtmlString(wrapper);
}