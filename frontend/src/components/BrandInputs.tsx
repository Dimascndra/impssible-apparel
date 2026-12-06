import React, { useMemo, useRef, useState } from 'react';
import Select, { type StylesConfig, type SingleValue } from 'react-select';
import DatePicker, { registerLocale } from 'react-datepicker';
import { id as idLocale } from 'date-fns/locale/id';
import { format } from 'date-fns';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Search, Calendar, X, Upload, FileText } from 'lucide-react';

registerLocale('id', idLocale);

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type BrandInputVariant = 'light' | 'dark';
export type BrandInputSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<BrandInputVariant, string> = {
  light:
    'bg-white text-neutral-900 placeholder:text-[#6b7280] border border-[#949188] [color-scheme:light] ' +
    'focus:outline-none focus:border-[#e01616] focus:ring-2 focus:ring-[#e01616]/20 ' +
    'disabled:bg-neutral-100 disabled:text-neutral-500 disabled:cursor-not-allowed',
  dark:
    'bg-[#121214] text-white placeholder:text-neutral-400 border border-[#666670] [color-scheme:dark] ' +
    'focus:outline-none focus:border-[#ff3b3b] focus:ring-2 focus:ring-[#ff3b3b]/25 ' +
    'disabled:bg-[#1a1a1e] disabled:text-neutral-500 disabled:cursor-not-allowed',
};

const SIZE_CLASSES: Record<BrandInputSize, string> = {
  sm: 'px-2.5 py-1.5 rounded-lg text-xs min-h-[32px]',
  md: 'px-3 py-2 rounded-xl text-xs min-h-[38px]',
  lg: 'px-4 py-3 rounded-xl text-sm min-h-[46px]',
};

/** Parse YYYY-MM-DD into a local Date without UTC timezone day-shift. */
function parseYmdDate(val: unknown): Date | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(val.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const parsed = new Date(year, month, day);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface BrandDatePickerProps {
  id?: string;
  name?: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  variant?: BrandInputVariant;
  inputSize?: BrandInputSize;
  className?: string;
  wrapperClassName?: string;
  minDate?: Date;
  maxDate?: Date;
}

/**
 * Interactive Indonesian DatePicker (react-datepicker + date-fns locale `id`)
 * emitting standard YYYY-MM-DD strings for seamless form/API compatibility.
 */
export const BrandDatePicker: React.FC<BrandDatePickerProps> = ({
  id,
  name,
  value = '',
  onChange,
  placeholder = 'Pilih tanggal...',
  required,
  disabled,
  variant = 'light',
  inputSize = 'md',
  className,
  wrapperClassName,
  minDate,
  maxDate,
}) => {
  const selectedDate = useMemo(() => parseYmdDate(value), [value]);

  const emitChange = (nextVal: string) => {
    if (!onChange) return;
    const syntheticEvent = {
      target: { value: nextVal, name: name || '' },
      currentTarget: { value: nextVal, name: name || '' },
    } as React.ChangeEvent<HTMLInputElement>;
    onChange(syntheticEvent);
  };

  return (
    <div className={cn('relative w-full', wrapperClassName)}>
      <DatePicker
        id={id}
        name={name}
        selected={selectedDate}
        onChange={(date: Date | null) => {
          emitChange(date ? format(date, 'yyyy-MM-dd') : '');
        }}
        locale="id"
        dateFormat="dd MMM yyyy"
        placeholderText={placeholder}
        required={required}
        disabled={disabled}
        minDate={minDate}
        maxDate={maxDate}
        showMonthDropdown
        showYearDropdown
        dropdownMode="select"
        autoComplete="off"
        portalId="brand-datepicker-portal"
        popperClassName="brand-datepicker-popper"
        calendarClassName={cn('brand-datepicker', variant === 'dark' && 'brand-datepicker--dark')}
        wrapperClassName="brand-datepicker-wrapper"
        className={cn(
          'w-full transition-colors duration-150 pr-14',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[inputSize],
          className
        )}
      />

      <div className="absolute inset-y-0 right-0 flex items-center gap-1 pr-2.5">
        {!required && !disabled && selectedDate && (
          <button
            type="button"
            onClick={() => emitChange('')}
            aria-label="Hapus tanggal"
            className={cn(
              'p-0.5 rounded-full transition-colors',
              variant === 'dark'
                ? 'text-neutral-400 hover:text-white hover:bg-neutral-800'
                : 'text-neutral-500 hover:text-neutral-900 hover:bg-neutral-200'
            )}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <Calendar
          aria-hidden="true"
          className={cn(
            'w-4 h-4 pointer-events-none',
            variant === 'dark' ? 'text-neutral-400' : 'text-neutral-600'
          )}
        />
      </div>
    </div>
  );
};
BrandDatePicker.displayName = 'BrandDatePicker';

export interface BrandInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  variant?: BrandInputVariant;
  inputSize?: BrandInputSize;
  leftIcon?: React.ReactNode;
  wrapperClassName?: string;
}

/**
 * Standardized brand input. Automatically upgrades `type="date"` to BrandDatePicker.
 */
export const BrandInput = React.forwardRef<HTMLInputElement, BrandInputProps>(
  ({ variant = 'light', inputSize = 'md', leftIcon, wrapperClassName, className, type, ...props }, ref) => {
    if (type === 'date') {
      return (
        <BrandDatePicker
          id={props.id}
          name={props.name}
          value={typeof props.value === 'string' ? props.value : ''}
          onChange={props.onChange}
          placeholder={props.placeholder || 'Pilih tanggal...'}
          required={props.required}
          disabled={props.disabled}
          variant={variant}
          inputSize={inputSize}
          className={className}
          wrapperClassName={wrapperClassName}
        />
      );
    }

    const iconPad = leftIcon ? (inputSize === 'lg' ? 'pl-10' : 'pl-9') : '';
    const inputEl = (
      <input
        ref={ref}
        type={type}
        className={cn(
          'w-full transition-colors duration-150',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[inputSize],
          type === 'number' && 'tabular-nums',
          iconPad,
          className
        )}
        {...props}
      />
    );

    if (!leftIcon) {
      return inputEl;
    }

    return (
      <div className={cn('relative w-full', wrapperClassName)}>
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-y-0 left-0 flex items-center',
            inputSize === 'lg' ? 'pl-3.5' : 'pl-3',
            variant === 'dark' ? 'text-neutral-400' : 'text-neutral-600'
          )}
        >
          {leftIcon}
        </span>
        {inputEl}
      </div>
    );
  }
);
BrandInput.displayName = 'BrandInput';

export interface BrandSearchInputProps extends Omit<BrandInputProps, 'leftIcon'> {
  iconClassName?: string;
}

/**
 * Standardized brand search input with integrated Search icon.
 */
export const BrandSearchInput = React.forwardRef<HTMLInputElement, BrandSearchInputProps>(
  ({ type = 'text', iconClassName, ...props }, ref) => {
    return (
      <BrandInput
        ref={ref}
        type={type}
        leftIcon={<Search className={cn('w-4 h-4', iconClassName)} />}
        {...props}
      />
    );
  }
);
BrandSearchInput.displayName = 'BrandSearchInput';

export interface SelectOptionItem {
  value: string;
  label: string;
  isDisabled?: boolean;
}

function extractOptionsFromChildren(children: React.ReactNode): SelectOptionItem[] {
  const list: SelectOptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      list.push(...extractOptionsFromChildren((child.props as { children?: React.ReactNode }).children));
      return;
    }
    if (child.type === 'option') {
      const optProps = child.props as React.OptionHTMLAttributes<HTMLOptionElement>;
      const rawVal = optProps.value !== undefined ? String(optProps.value) : String(optProps.children ?? '');
      const labelText =
        typeof optProps.children === 'string' || typeof optProps.children === 'number'
          ? String(optProps.children)
          : React.Children.toArray(optProps.children)
              .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : ''))
              .join('') || rawVal;
      list.push({
        value: rawVal,
        label: labelText,
        isDisabled: Boolean(optProps.disabled),
      });
    }
  });
  return list;
}

export interface BrandSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  variant?: BrandInputVariant;
  inputSize?: BrandInputSize;
  options?: SelectOptionItem[];
  searchable?: boolean;
  placeholder?: string;
}

const SELECT_HEIGHT: Record<BrandInputSize, number> = {
  sm: 32,
  md: 38,
  lg: 46,
};

const SELECT_RADIUS: Record<BrandInputSize, number> = {
  sm: 8,
  md: 12,
  lg: 12,
};

const SELECT_FONT_SIZE: Record<BrandInputSize, string> = {
  sm: '0.75rem',
  md: '0.75rem',
  lg: '0.875rem',
};

/**
 * Select2-style searchable brand dropdown powered by `react-select`.
 * Parses `<option>` children automatically and portals menu above modals.
 */
export const BrandSelect: React.FC<BrandSelectProps> = ({
  variant = 'light',
  inputSize = 'md',
  options: optionsProp,
  searchable,
  placeholder = 'Pilih opsi...',
  className,
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  required,
  name,
  id,
}) => {
  const parsedOptions = useMemo(
    () => (optionsProp ? optionsProp : extractOptionsFromChildren(children)),
    [optionsProp, children]
  );

  const currentValueStr = value !== undefined ? String(value) : defaultValue !== undefined ? String(defaultValue) : '';
  const selectedOption = useMemo(
    () => parsedOptions.find((o) => o.value === currentValueStr) || null,
    [parsedOptions, currentValueStr]
  );

  const isDark = variant === 'dark';
  const heightPx = SELECT_HEIGHT[inputSize];
  const radiusPx = SELECT_RADIUS[inputSize];
  const fontSize = SELECT_FONT_SIZE[inputSize];
  const isSearchable = searchable ?? parsedOptions.length > 4;

  const customStyles = useMemo<StylesConfig<SelectOptionItem, false>>(
    () => ({
      container: (base) => ({
        ...base,
        width: '100%',
      }),
      control: (base, state) => ({
        ...base,
        minHeight: `${heightPx}px`,
        borderRadius: `${radiusPx}px`,
        fontSize,
        fontWeight: 500,
        backgroundColor: disabled
          ? isDark
            ? '#1a1a1e'
            : '#f5f5f5'
          : isDark
            ? '#121214'
            : '#ffffff',
        borderColor: state.isFocused
          ? isDark
            ? '#ff3b3b'
            : '#e01616'
          : isDark
            ? '#666670'
            : '#949188',
        boxShadow: state.isFocused
          ? isDark
            ? '0 0 0 2px rgba(255, 59, 59, 0.25)'
            : '0 0 0 2px rgba(224, 22, 22, 0.20)'
          : 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        '&:hover': {
          borderColor: state.isFocused
            ? isDark
              ? '#ff3b3b'
              : '#e01616'
            : isDark
              ? '#8c8c96'
              : '#6b6860',
        },
      }),
      valueContainer: (base) => ({
        ...base,
        padding: inputSize === 'sm' ? '0 8px' : '2px 10px',
      }),
      singleValue: (base) => ({
        ...base,
        color: isDark ? '#ffffff' : '#171717',
      }),
      input: (base) => ({
        ...base,
        color: isDark ? '#ffffff' : '#171717',
        margin: 0,
        padding: 0,
      }),
      placeholder: (base) => ({
        ...base,
        color: isDark ? '#a3a3a3' : '#6b7280',
      }),
      indicatorSeparator: () => ({
        display: 'none',
      }),
      dropdownIndicator: (base, state) => ({
        ...base,
        padding: inputSize === 'sm' ? '4px 6px' : '6px 8px',
        color: isDark ? '#a3a3a3' : '#525252',
        transform: state.selectProps.menuIsOpen ? 'rotate(180deg)' : 'none',
        transition: 'transform 150ms ease, color 150ms ease',
        '&:hover': {
          color: isDark ? '#ffffff' : '#171717',
        },
      }),
      menuPortal: (base) => ({
        ...base,
        zIndex: 9999,
      }),
      menu: (base) => ({
        ...base,
        backgroundColor: isDark ? '#18181b' : '#ffffff',
        border: `1px solid ${isDark ? '#666670' : '#949188'}`,
        borderRadius: '12px',
        boxShadow: isDark
          ? '0 14px 36px rgba(0, 0, 0, 0.5)'
          : '0 14px 36px rgba(0, 0, 0, 0.14)',
        overflow: 'hidden',
        marginTop: '4px',
      }),
      menuList: (base) => ({
        ...base,
        padding: '4px',
        maxHeight: '240px',
      }),
      option: (base, state) => ({
        ...base,
        fontSize,
        fontWeight: state.isSelected ? 700 : 500,
        borderRadius: '8px',
        padding: '8px 10px',
        cursor: state.isDisabled ? 'not-allowed' : 'pointer',
        backgroundColor: state.isSelected
          ? '#e01616'
          : state.isFocused
            ? isDark
              ? '#27272a'
              : '#fff1f1'
            : 'transparent',
        color: state.isSelected
          ? '#ffffff'
          : state.isFocused
            ? isDark
              ? '#ffffff'
              : '#991b1b'
            : isDark
              ? '#ffffff'
              : '#171717',
        opacity: state.isDisabled ? 0.5 : 1,
        '&:active': {
          backgroundColor: '#e01616',
          color: '#ffffff',
        },
      }),
      noOptionsMessage: (base) => ({
        ...base,
        fontSize,
        color: isDark ? '#a3a3a3' : '#525252',
      }),
    }),
    [disabled, fontSize, heightPx, inputSize, isDark, radiusPx]
  );

  return (
    <div className={cn('relative', className?.includes('w-auto') ? 'min-w-[140px]' : 'w-full', className)}>
      <Select<SelectOptionItem, false>
        inputId={id}
        name={name}
        options={parsedOptions}
        value={selectedOption}
        onChange={(opt: SingleValue<SelectOptionItem>) => {
          if (!onChange) return;
          const nextValue = opt ? opt.value : '';
          const syntheticEvent = {
            target: { value: nextValue, name: name || '' },
            currentTarget: { value: nextValue, name: name || '' },
          } as React.ChangeEvent<HTMLSelectElement>;
          onChange(syntheticEvent);
        }}
        isDisabled={disabled}
        isSearchable={isSearchable}
        placeholder={placeholder}
        noOptionsMessage={() => 'Tidak ada pilihan yang cocok'}
        styles={customStyles}
        menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
        menuPosition="fixed"
        menuPlacement="auto"
      />
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          value={currentValueStr}
          required
          onChange={() => {}}
          className="sr-only"
        />
      )}
    </div>
  );
};
BrandSelect.displayName = 'BrandSelect';

export interface BrandTextAreaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  variant?: BrandInputVariant;
  inputSize?: BrandInputSize;
}

/**
 * Standardized brand textarea matching BrandInput contrast and focus styling.
 */
export const BrandTextArea = React.forwardRef<HTMLTextAreaElement, BrandTextAreaProps>(
  ({ variant = 'light', inputSize = 'md', className, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        className={cn(
          'w-full transition-colors duration-150',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[inputSize],
          className
        )}
        {...props}
      />
    );
  }
);
BrandTextArea.displayName = 'BrandTextArea';

export type BrandFileInputProps = React.InputHTMLAttributes<HTMLInputElement>;

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || !accept.trim()) return true;
  const rules = accept
    .split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  const fileName = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return rules.some((rule) => {
    if (rule.startsWith('.')) return fileName.endsWith(rule);
    if (rule.endsWith('/*')) return mime.startsWith(rule.slice(0, -1));
    return mime === rule;
  });
}

/**
 * Custom Impossible Apparel drag-and-drop file picker replacing raw browser file inputs.
 */
export const BrandFileInput = React.forwardRef<HTMLInputElement, BrandFileInputProps>(
  ({ className, onChange, multiple, accept, disabled, id, name, ...props }, ref) => {
    const internalRef = useRef<HTMLInputElement | null>(null);
    const dragDepthRef = useRef(0);
    const [isDragging, setIsDragging] = useState(false);
    const [pickedFiles, setPickedFiles] = useState<File[]>([]);
    const [dropHint, setDropHint] = useState<string | null>(null);

    const setRefs = (el: HTMLInputElement | null) => {
      internalRef.current = el;
      if (typeof ref === 'function') ref(el);
      else if (ref) (ref as React.MutableRefObject<HTMLInputElement | null>).current = el;
    };

    const syncAndEmit = (nextFiles: File[]) => {
      setPickedFiles(nextFiles);
      const dt = new DataTransfer();
      nextFiles.forEach((f) => dt.items.add(f));
      if (internalRef.current) {
        internalRef.current.files = dt.files;
      }
      if (onChange) {
        const syntheticEvent = {
          target: { files: nextFiles.length > 0 ? dt.files : null, name: name || '' },
          currentTarget: { files: nextFiles.length > 0 ? dt.files : null, name: name || '' },
        } as unknown as React.ChangeEvent<HTMLInputElement>;
        onChange(syntheticEvent);
      }
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setDropHint(null);
      const incoming = e.target.files ? Array.from(e.target.files) : [];
      if (incoming.length === 0) {
        setPickedFiles([]);
        if (onChange) onChange(e);
        return;
      }
      if (multiple) {
        const merged = [...pickedFiles];
        incoming.forEach((f) => {
          if (!merged.some((m) => m.name === f.name && m.size === f.size)) {
            merged.push(f);
          }
        });
        syncAndEmit(merged);
      } else {
        syncAndEmit([incoming[0]]);
      }
    };

    const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled) return;
      dragDepthRef.current += 1;
      setIsDragging(true);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (!disabled && e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
    };

    const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragging(false);
      }
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragging(false);
      if (disabled) return;

      const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
      if (dropped.length === 0) return;

      const valid = dropped.filter((f) => matchesAccept(f, accept));
      if (valid.length === 0) {
        setDropHint('Format berkas yang dijatuhkan tidak sesuai.');
        return;
      }
      setDropHint(valid.length < dropped.length ? 'Sebagian berkas diabaikan karena format tidak sesuai.' : null);

      if (multiple) {
        const merged = [...pickedFiles];
        valid.forEach((f) => {
          if (!merged.some((m) => m.name === f.name && m.size === f.size)) {
            merged.push(f);
          }
        });
        syncAndEmit(merged);
      } else {
        syncAndEmit([valid[0]]);
      }
    };

    const handleRemoveOne = (idx: number, e: React.MouseEvent) => {
      e.stopPropagation();
      setDropHint(null);
      const next = pickedFiles.filter((_, i) => i !== idx);
      if (next.length === 0 && internalRef.current) {
        internalRef.current.value = '';
      }
      syncAndEmit(next);
    };

    const handleClear = (e: React.MouseEvent) => {
      e.stopPropagation();
      setDropHint(null);
      if (internalRef.current) {
        internalRef.current.value = '';
      }
      syncAndEmit([]);
    };

    return (
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !disabled && internalRef.current?.click()}
        className={cn(
          'w-full rounded-xl border border-dashed p-3.5 transition-colors cursor-pointer select-none',
          isDragging
            ? 'border-[#e01616] bg-[#fff1f1] ring-2 ring-[#e01616]/25'
            : 'border-[#949188] bg-[#f9f8f5] hover:border-[#6b6860] hover:bg-[#f4f2ec]',
          'focus-within:border-[#e01616] focus-within:ring-2 focus-within:ring-[#e01616]/20',
          disabled && 'opacity-60 cursor-not-allowed',
          className
        )}
      >
        <input
          ref={setRefs}
          id={id}
          name={name}
          type="file"
          multiple={multiple}
          accept={accept}
          disabled={disabled}
          onChange={handleFileChange}
          className="sr-only"
          {...props}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                internalRef.current?.click();
              }}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-xs font-bold transition shrink-0',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e01616] disabled:opacity-50',
                isDragging ? 'bg-[#e01616]' : 'bg-[#090909] hover:bg-[#1f1f23]'
              )}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {isDragging
                  ? 'Lepaskan di Sini'
                  : pickedFiles.length > 0 && multiple
                    ? 'Tambah Berkas'
                    : pickedFiles.length > 0
                      ? 'Ganti Berkas'
                      : multiple
                        ? 'Pilih Berkas'
                        : 'Pilih File'}
              </span>
            </button>

            <span className={cn('text-xs truncate', isDragging ? 'font-bold text-[#991b1b]' : 'text-neutral-700')}>
              {isDragging
                ? 'Jatuhkan berkas ke area ini...'
                : pickedFiles.length === 0
                  ? 'Tarik & lepas berkas ke sini, atau klik untuk memilih'
                  : `${pickedFiles.length} berkas dipilih`}
            </span>
          </div>

          {pickedFiles.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#b41f1a] hover:bg-[#fff1f1] transition"
            >
              <X className="w-3 h-3" />
              <span>Hapus Semua</span>
            </button>
          )}
        </div>

        {dropHint && (
          <p className="mt-2 text-[11px] font-semibold text-[#b41f1a]">{dropHint}</p>
        )}

        {pickedFiles.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {pickedFiles.map((f, idx) => (
              <span
                key={`${f.name}-${f.size}-${idx}`}
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-white border border-[#d8d5ce] text-[11px] font-medium text-neutral-800 max-w-full cursor-default"
              >
                <FileText className="w-3 h-3 text-[#e01616] shrink-0" />
                <span className="truncate max-w-[160px]">{f.name}</span>
                <span className="text-neutral-500 text-[10px]">({Math.max(1, Math.ceil(f.size / 1024))} KB)</span>
                <button
                  type="button"
                  onClick={(e) => handleRemoveOne(idx, e)}
                  aria-label={`Hapus ${f.name}`}
                  className="p-0.5 rounded hover:bg-[#fff1f1] text-neutral-500 hover:text-[#b41f1a] transition"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }
);
BrandFileInput.displayName = 'BrandFileInput';

export type BrandCheckboxProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Standardized checkbox with Impossible Apparel accent color and accessible focus ring.
 */
export const BrandCheckbox = React.forwardRef<HTMLInputElement, BrandCheckboxProps>(
  ({ className, ...props }, ref) => {
    return (
      <input
        ref={ref}
        type="checkbox"
        className={cn(
          'w-4 h-4 rounded border border-[#949188] accent-[#e01616] text-[#e01616] [color-scheme:light] cursor-pointer ' +
            'focus:outline-none focus:ring-2 focus:ring-[#e01616]/25',
          className
        )}
        {...props}
      />
    );
  }
);
BrandCheckbox.displayName = 'BrandCheckbox';
