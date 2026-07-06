"use client";

import type { ClientField } from "@/lib/class/types";

// One answer field: a textarea (text) or radio choices (mcq). The student's own
// answer is selectable (so they can copy it out); paste is blocked globally in
// StudentLive. Ported from in_class_work_app/web/src/components/QuestionField.tsx.

export default function QuestionField({
  field,
  value,
  onChange,
  disabled,
}: {
  field: ClientField;
  value: string;
  onChange: (fieldId: string, value: string) => void;
  disabled: boolean;
}) {
  const labelId = `lbl-${field.id}`;
  const sizeClass = field.size === "short" ? " qfield-short" : field.size === "long" ? " qfield-long" : "";
  return (
    <div className="field-block">
      <label id={labelId} htmlFor={`f-${field.id}`}>
        {field.label}
        {field.required && <span className="error" aria-hidden="true"> *</span>}
      </label>

      {field.type === "text" ? (
        <textarea
          id={`f-${field.id}`}
          className={sizeClass.trim() || undefined}
          value={value}
          disabled={disabled}
          required={field.required}
          aria-required={field.required}
          aria-labelledby={labelId}
          onChange={(e) => onChange(field.id, e.target.value)}
        />
      ) : (
        <div role="radiogroup" aria-labelledby={labelId} aria-required={field.required}>
          {(field.choices ?? []).map((c) => {
            const selected = value === c.id;
            return (
              <label key={c.id} className={`choice${selected ? " selected" : ""}`}>
                <input
                  type="radio"
                  name={`f-${field.id}`}
                  value={c.id}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onChange(field.id, c.id)}
                />
                <span>{c.text}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
