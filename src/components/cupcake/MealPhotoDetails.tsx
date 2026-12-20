// Keep the shortcuts in the same editable draft as the user's description.
// Only replace a line made by that group. A tap never estimates or saves.
const shortcuts = [
  { label: 'Dish size', choices: [
    ['Small', 'The dish was small.'], ['Medium', 'The dish was medium.'], ['Large', 'The dish was large.'],
  ], custom: /\b(?:small|medium|regular|large|jumbo|big|standard|normal|inches|inch|cm|oz|grams?)\b|\d\s*g\b/i },
  { label: 'How much you ate', choices: [
    ['Half', 'I ate half of it.'], ['All of it', 'I ate all of it.'],
  ], custom: /\b(?:all|whole|entire|everything|half|quarter|third|shared|split|some|most|none|left|except|only|part|finished)\b|[%¼½¾⅓⅔]/i },
];

export function MealPhotoDetails({note, onChange}: {note:string; onChange:(text:string)=>void}) {
  const lines = note.split('\n');
  return <>{shortcuts.map(({label,choices,custom}) => {
    const selected = lines.findIndex(line => choices.some(([,sentence]) => line === sentence));
    const freeText = lines.filter((_,i) => i !== selected).join('\n');
    // Don't contradict a typed amount, or drop existing text to fit the limit.
    if (selected === -1 && custom.test(freeText)) return null;
    return <div key={label} className="cc-meal-photo-options" role="group" aria-label={label}>
      <span>{label}</span>
      {choices.map(([name,sentence]) => {
        const pressed = lines[selected] === sentence;
        const next = pressed ? freeText : selected === -1 ? [note,sentence].filter(Boolean).join('\n')
          : lines.map((line,i) => i === selected ? sentence : line).join('\n');
        return <button key={name} type="button" className="cc-photo-clarification__chip" aria-pressed={pressed}
          disabled={next.length>1000 || (!pressed && custom.test(freeText))} onClick={()=>onChange(next)}>{name}</button>;
      })}
    </div>;
  })}</>;
}
