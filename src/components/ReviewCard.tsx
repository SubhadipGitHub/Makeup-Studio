import type { CSSProperties } from 'react';
import { formatDate } from '../lib/format';
import type { Review } from '../lib/types';
import { Icon } from './ui';

/** One client review. Google reviews link back to the original and say where they were posted. */
export default function ReviewCard({ r, compact, index = 0 }: { r: Review; compact?: boolean; index?: number }) {
  const when = formatDate(r.reviewed_on ?? r.created_at, { month: 'long', year: 'numeric' });
  return (
    <blockquote className={`review reveal${compact ? ' compact' : ''}${r.photo_url ? ' has-photo' : ''}`} style={{ '--d': index } as CSSProperties}>
      {r.photo_url && <img className="review-photo" src={r.photo_url} alt={r.display_name ? `Photo shared by ${r.display_name}` : 'Photo shared with this review'} loading="lazy" />}
      <div className="review-body">
        {r.rating ? <p className="review-stars" aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating)}<span aria-hidden="true">{'★'.repeat(5 - r.rating)}</span></p> : null}
        <p className="review-text">“{r.text}”</p>
        <footer>
          {r.display_name && <span className="review-name">{r.display_name}</span>}
          <span className="review-meta">
            {when}
            {r.source === 'google' && r.source_url && <> · <a href={r.source_url} target="_blank" rel="noopener noreferrer">Posted on Google<Icon name="external" size={13} /></a></>}
          </span>
        </footer>
      </div>
    </blockquote>
  );
}
