import { Check, Clock3, NotebookPen, Scan, ScanLine, UploadCloud } from 'lucide-react';
import './meal-photo-scan.css';

/** A quiet, inline version for on-device checks and the Today dial. */
export function PhotoScanMark() {
  return <span className="cc-scan-mark" aria-hidden="true"><Scan size="100%" /></span>;
}

const states = {
  uploading: { step: 0, message: 'Sending your meal photo…' },
  queued: { step: 1, message: 'Photo saved. Waiting to estimate your meal…' },
  running: { step: 1, message: 'Estimating your meal…' },
  completed: { step: 2, message: 'Checking your food log…' },
};

/** Completed here means the worker has finished. Only the caller can verify a saved meal. */
export function MealPhotoScan({ image, phase }: { image: string; phase: keyof typeof states }) {
  const { step, message } = states[phase];
  const icons = [UploadCloud, phase === 'queued' ? Clock3 : ScanLine, NotebookPen];
  return <div className="cc-meal-scan" data-phase={phase}>
    <div className="cc-meal-scan-frame">
      <img src={image} alt="Selected meal photo" />
      {phase === 'running' && <span className="cc-meal-scan-beam" aria-hidden="true" />}
    </div>
    <div className="cc-meal-scan-steps" aria-hidden="true">
      {['Photo', 'Estimate', 'Food log'].map((label, index) => {
        const Icon = index < step ? Check : icons[index];
        return <span key={label} data-state={index < step ? 'done' : index === step ? 'active' : 'next'}>
          <i><Icon size={16} strokeWidth={2.25} /></i>{label}
        </span>;
      })}
    </div>
    <p role="status" aria-atomic="true">{message}</p>
  </div>;
}
