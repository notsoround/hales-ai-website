import { callStepMessage, callExerciseMessage, memberUpdateMessage } from './accountVoicePostCall';
import type { CallReviewActivity, VoicePostCall } from './accountVoicePostCall';
import { missedCallReviewUrl as callsUrl } from './missedCallVoiceReview';
import ActivityReviewCard from './ActivityReviewCard';

const timing = (source: CallReviewActivity['source']) => source === 'live' ? 'during the conversation' : 'after the conversation';
const countCalls = (count: number) => count === 1 ? '1 missed call' : `${count} missed calls`;

export default function VoicePostCallNote({ postCall, canOpenUpdates, onReview, onCheck }: {
  postCall: VoicePostCall;
  canOpenUpdates: boolean;
  onReview?: () => void;
  onCheck: () => void;
}) {
  const { note, review, followUpNotes, suggestedUpdatePreviews } = postCall;
  const mealSuggestions = suggestedUpdatePreviews.filter(line => line.startsWith('Meal: '));
  const receipt = review?.receipt;
  const member = postCall.memberUpdates;
  const message = memberUpdateMessage(member);
  if (postCall.activityReview && !postCall.activityReview.steps && !postCall.activityReview.exercise &&
      !member && !postCall.state && !postCall.steps && !postCall.exercise && !note && !review && !followUpNotes.length && !suggestedUpdatePreviews.length) return null;
  return <section className="cc-card cc-voice-post-call" aria-label="Post-call note">
    <h4>Post-call note</h4>
    {postCall.state === 'awaiting_evidence' && <>
      <p role="status">Waiting for the voice service to finish the transcript and check for updates.</p>
      <button type="button" className="cc-text-button" onClick={onCheck}>Check post-call status</button>
    </>}
    {postCall.state === 'unavailable' && <p>A post-call note needs verified speech. The app could not verify this call’s speech.</p>}
    {postCall.steps && <p role="status"><strong>{callStepMessage(postCall.steps)}</strong></p>}
    {postCall.exercise && <p role="status"><strong>{callExerciseMessage(postCall.exercise)}</strong></p>}
    {message && <p role="status"><strong>{message}</strong></p>}
    {!!member?.review.length && <details><summary>Check remaining items ({member.review.length})</summary>
      <ul>{member.review.map(line => <li key={line}>{line}</li>)}</ul>
      <p className="cc-muted cc-small">Only add what’s missing from your logs.</p>
    </details>}
    {postCall.activityReview && <ActivityReviewCard review={postCall.activityReview} />}
    {!!mealSuggestions.length && <section aria-label="Meal suggestions">
      <strong>{mealSuggestions.length === 1 ? 'Meal suggestion' : 'Meal suggestions'}</strong>
      <ul>{mealSuggestions.map(line => <li key={line}>{line.slice(6)}</li>)}</ul>
      <p className="cc-small">Saving the conversation doesn’t log food. Check Food log before adding anything.
        {canOpenUpdates && <> <a href="#voice-suggested-updates">Review food from this call</a></>}</p>
    </section>}
    {note && <p>{note.summary}</p>}
    {followUpNotes.length > 0 && <>
      <h5>Follow-up notes</h5>
      <ul>{followUpNotes.map(line => <li key={line}>{line}</li>)}</ul>
    </>}
    {review && <section aria-label="Missed-call outcome">
      <h5>Missed-call review</h5>
      {(review.state === 'completed' || review.state === 'already_applied') && receipt && <>
        <p>{countCalls(receipt.newlyMarked)} marked reviewed {timing(review.source)}.</p>
        <p className="cc-muted cc-small">Confirmed <time dateTime={receipt.confirmedAt}>{new Date(receipt.confirmedAt).toLocaleString()}</time></p>
        {review.currentPendingCount !== undefined && review.currentPendingCount > 0 && <p>{countCalls(review.currentPendingCount)} were still waiting at the last check.</p>}
        <a className="cc-text-button" href={callsUrl('reviewed')}>Open Reviewed</a>
      </>}
      {review.state === 'already_applied' && !receipt && <>
        <p>The requested calls were already reviewed when the app checked.</p>
        <a className="cc-text-button" href={callsUrl('reviewed')}>Open Reviewed</a>
      </>}
      {review.state === 'pending_confirmation' && <>
        <p>{review.requestedCount ? `Review of ${countCalls(review.requestedCount)} is waiting for confirmation.` : 'Missed-call review is waiting for confirmation.'}</p>
        {onReview ? <button type="button" className="cc-text-button" onClick={onReview}>Show confirmation</button>
          : <a className="cc-text-button" href={callsUrl('pending')}>Open missed calls</a>}
      </>}
      {review.state === 'cancelled' && <p>Missed-call review was cancelled {timing(review.source)}.</p>}
      {review.state === 'failed' && <><p>The app could not confirm missed-call review {timing(review.source)}.</p>
        <a className="cc-text-button" href={callsUrl('pending')}>Check missed calls</a></>}
      {review.state === 'unavailable' && <><p>The app could not check the waiting calls {timing(review.source)}.</p>
        <a className="cc-text-button" href={callsUrl('pending')}>Check missed calls</a></>}
    </section>}
    {suggestedUpdatePreviews.length > mealSuggestions.length && <>
      <details><summary>Suggested updates</summary><ul>{suggestedUpdatePreviews.filter(line => !line.startsWith('Meal: ')).map(line => <li key={line}>{line}</li>)}</ul></details>
      {canOpenUpdates && <p><a href="#voice-suggested-updates">Review other suggested updates</a> before saving them.</p>}
    </>}
  </section>;
}
