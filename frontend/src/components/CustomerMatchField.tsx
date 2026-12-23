import { useMemo, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Row } from "@/store";
import { cn } from "@/utils/utils";

export function CustomerMatchField({
  id,
  label,
  hint,
  value,
  onChange,
  customers,
  disabled,
}: {
  id: string;
  label: string;
  hint?: string;
  /** Selected customer display name (matches appointment.customer). */
  value: string;
  onChange: (next: { name: string; customerId: string; phone: string }) => void;
  customers: Row[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => {
    const name = value.trim();
    if (!name) return null;
    return (
      customers.find((c) => String(c["name"] ?? "").trim() === name) ??
      customers.find((c) => String(c.id) === name) ??
      null
    );
  }, [customers, value]);

  const placeholder = customers.length === 0 ? "No customers yet" : "Search name or phone…";

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      {hint ? <p className="mb-2 mt-1 text-xs text-muted-foreground">{hint}</p> : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className="mt-1.5 w-full justify-between font-normal"
          >
            <span className="truncate">
              {selected
                ? `${String(selected["name"] ?? "Customer")}${
                    String(selected["phone"] ?? "").trim() ? ` · ${String(selected["phone"])}` : ""
                  }`
                : value.trim() || placeholder}
            </span>
            <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
          <Command>
            <CommandInput placeholder={placeholder} />
            <CommandList>
              <CommandEmpty>No customer found.</CommandEmpty>
              <CommandGroup>
                {customers.map((c) => {
                  const name = String(c["name"] ?? "").trim() || "Guest";
                  const phone = String(c["phone"] ?? "").trim();
                  const active = selected ? String(selected.id) === String(c.id) : value.trim() === name;
                  return (
                    <CommandItem
                      key={String(c.id)}
                      value={`${name} ${phone}`}
                      onSelect={() => {
                        onChange({ name, customerId: String(c.id), phone });
                        setOpen(false);
                      }}
                    >
                      <Check className={cn("mr-2 size-4", active ? "opacity-100" : "opacity-0")} />
                      <span className="truncate">
                        {name}
                        {phone ? <span className="text-muted-foreground"> · {phone}</span> : null}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
