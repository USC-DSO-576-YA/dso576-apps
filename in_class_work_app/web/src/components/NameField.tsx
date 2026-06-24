"use client";

// Student name entry. With a roster, an autocomplete (datalist) nudges students
// to the canonical spelling; without one, a plain text box.

export default function NameField({
  value,
  onChange,
  names,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  names: string[];
  disabled?: boolean;
}) {
  const hasRoster = names.length > 0;
  return (
    <div className="field-block">
      <label htmlFor="student-name">Your name</label>
      <input
        id="student-name"
        type="text"
        value={value}
        disabled={disabled}
        autoComplete="off"
        list={hasRoster ? "roster-names" : undefined}
        placeholder={hasRoster ? "Start typing your name…" : "Type your full name"}
        onChange={(e) => onChange(e.target.value)}
      />
      {hasRoster && (
        <datalist id="roster-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      )}
    </div>
  );
}
