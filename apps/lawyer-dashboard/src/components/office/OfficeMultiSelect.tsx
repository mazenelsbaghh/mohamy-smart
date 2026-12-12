import { Select, type SelectProps } from '@heroui/react';
import { useId } from 'react';

type OfficeMultiSelectProps = Omit<SelectProps, 'selectionMode' | 'listboxProps'>;

export function OfficeMultiSelect({ classNames, id, onOpenChange, ...props }: OfficeMultiSelectProps) {
  const generatedId = useId();
  const triggerId = id ?? generatedId;

  return (
    <Select
      {...props}
      id={triggerId}
      selectionMode="multiple"
      classNames={{
        ...classNames,
        base: ['office-multi-select', classNames?.base],
        popoverContent: ['office-action-popover', 'office-multi-select-options', classNames?.popoverContent],
      }}
      listboxProps={{ escapeKeyBehavior: 'none' }}
      onOpenChange={open => {
        if (open) document.getElementById(triggerId)?.focus({ preventScroll: true });
        onOpenChange?.(open);
      }}
    />
  );
}
