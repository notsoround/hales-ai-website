import { Check, ChevronDown, ChevronRight, Layers } from 'lucide-react';
import { courseCalories, type MealCourses } from './mealCourses';
import { shortMealTitle } from './presentationText';
import './meal-courses.css';

export function MealCourseBreakdown({ group, currentId, locked, onSelect }: {
  group: MealCourses; currentId: string; locked: boolean; onSelect: (id: string) => void;
}) {
  return <details className="cc-meal-courses">
    <summary>
      <Layers size={17} aria-hidden="true"/>
      <span>{group.count}</span>
      <strong>{group.amount}</strong>
      <ChevronDown size={16} aria-hidden="true"/>
    </summary>
    <ol>{group.rows.map((row,i) => {
      const selected = row.id === currentId;
      const value = courseCalories(row);
      const label = shortMealTitle(row.description || 'Saved course');
      return <li key={row.id}>
        <button type="button" aria-current={selected ? 'true' : undefined} disabled={locked || selected}
          onClick={() => onSelect(row.id)}>
          <span>{i+1}</span>
          <span>{label}</span>
          <span>{value === null ? 'Unknown' : Math.round(value).toLocaleString() + ' kcal' + (row.totalIsPartial ? ' · partial' : '')}</span>
          {selected ? <Check size={15} aria-hidden="true"/> : <ChevronRight size={15} aria-hidden="true"/>}
        </button>
      </li>;
    })}</ol>
  </details>;
}
