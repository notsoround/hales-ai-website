// National Academies (2023), Dietary Reference Intakes for Energy, table 5-16.
// Coefficients for adults 19+, excluding pregnancy and lactation. Height in cm, weight in kg.
export const activityLabels = {
  inactive: 'Inactive', lowActive: 'Low active', active: 'Active', veryActive: 'Very active',
} as const;
export type UsualActivity = keyof typeof activityLabels;
type Coefficients = [intercept: number, height: number, weight: number];
const equations: Record<'male' | 'female', Record<UsualActivity, Coefficients>> = {
  male: {
    inactive: [753.07, 6.50, 14.10], lowActive: [581.47, 8.30, 14.94],
    active: [1004.82, 6.52, 15.91], veryActive: [-517.88, 15.61, 19.11],
  },
  female: {
    inactive: [584.90, 5.72, 11.71], lowActive: [575.77, 6.60, 12.14],
    active: [710.25, 6.54, 12.34], veryActive: [511.83, 9.07, 12.56],
  },
};
export type EstimateInputs = { age: string; heightIn: string; weightLb: string; sex: string; activity: string };

export function maintenanceEstimate(inputs: EstimateInputs): number | null {
  const age = Number(inputs.age), height = Number(inputs.heightIn), weight = Number(inputs.weightLb);
  if (!Number.isInteger(age) || age < 19 || age > 120 || !Number.isFinite(height) || height < 40 || height > 100
    || !Number.isFinite(weight) || weight <= 0 || (inputs.sex !== 'male' && inputs.sex !== 'female')
    || !Object.prototype.hasOwnProperty.call(activityLabels, inputs.activity)) return null;
  const [base, heightFactor, weightFactor] = equations[inputs.sex][inputs.activity as UsualActivity];
  const kcal = base - (inputs.sex === 'male' ? 10.83 : 7.01) * age
    + heightFactor * height * 2.54 + weightFactor * weight * 0.45359237;
  return Number.isFinite(kcal) && kcal > 0 ? Math.round(kcal) : null;
}
