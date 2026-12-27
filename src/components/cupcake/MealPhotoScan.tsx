import { Check, Clock3, NotebookPen, ReceiptText, Scan, ScanLine, UploadCloud } from 'lucide-react';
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
  return <PhotoScan image={image} phase={phase} {...states[phase]} />;
}

const receiptStates = {
  uploading: { step: 0, message: 'Saving your receipt photo…' },
  starting: { step: 1, message: 'Photo saved. Requesting a read…' },
  checking: { step: 1, message: 'Checking receipt reading…' },
  queued: { step: 1, message: 'Receipt saved. Waiting to read the photo…' },
  running: { step: 1, message: 'Reading your receipt…' },
  completed: { step: 2, message: 'Checking the saved receipt details…' },
};

/** A reopened request may have no local photo. Avoid another private image fetch. */
export function ReceiptPhotoScan({ image, phase }: { image?: string; phase: keyof typeof receiptStates }) {
  return <PhotoScan receipt image={image} phase={phase} {...receiptStates[phase]} />;
}

function PhotoScan({ image, phase, step, message, receipt = false }: {
  image?: string; phase: keyof typeof receiptStates; step: number; message: string; receipt?: boolean;
}) {
  const icons = [UploadCloud, phase === 'queued' ? Clock3 : ScanLine, receipt ? ReceiptText : NotebookPen];
  const labels = receipt ? ['Photo', 'Read', 'Details'] : ['Photo', 'Estimate', 'Food log'];
  return <div className={receipt ? 'cc-meal-scan cc-receipt-scan' : 'cc-meal-scan'} data-phase={phase}>
    <div className="cc-meal-scan-frame">
      {image ? <img src={image} alt={receipt ? 'Selected receipt photo' : 'Selected meal photo'} />
        : <ReceiptText size={60} aria-hidden="true" />}
      {(phase === 'running' || (receipt && phase === 'queued')) && <span className="cc-meal-scan-beam" aria-hidden="true" />}
    </div>
    <div className="cc-meal-scan-steps" aria-hidden="true">
      {labels.map((label, index) => {
        const Icon = index < step ? Check : icons[index];
        return <span key={label} data-state={index < step ? 'done' : index === step ? 'active' : 'next'}>
          <i><Icon size={16} strokeWidth={2.25} /></i>{label}
        </span>;
      })}
    </div>
    <p role="status" aria-atomic="true">{message}</p>
  </div>;
}
