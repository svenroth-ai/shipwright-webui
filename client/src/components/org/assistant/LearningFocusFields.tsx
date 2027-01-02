import type { LearningFocus } from "../../../lib/learningFocus";

export function LearningFocusFields({value,onChange,disabled=false}:{value:LearningFocus;onChange:(value:LearningFocus)=>void;disabled?:boolean}) {
  const fields = [
    ["objective", "Learning objective", "What should this assistant become better at?"],
    ["include", "What to notice", "Relevant preferences, examples and corrections."],
    ["exclude", "What to leave out", "Unrelated topics, incidental details and one-off instructions."],
    ["generalization", "When to generalize", "What transfers to other work, and what must remain a specific exception."],
  ] as const;
  return <div className="grid gap-4">{fields.map(([key,label,placeholder])=><label className="grid gap-2 font-medium" key={key}>
    {label}<textarea aria-label={label} className="org-control w-full" rows={key==="objective"?3:2} maxLength={1500} disabled={disabled} value={value[key]}
      placeholder={placeholder} onChange={event=>onChange({...value,[key]:event.target.value})}/>
  </label>)}</div>;
}
