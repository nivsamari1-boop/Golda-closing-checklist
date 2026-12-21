export default function Lightbox({ photo, onClose }) {
  if (!photo) return null;

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <button type="button" className="lightbox-close" onClick={onClose}>
        סגירה
      </button>
      <figure className="lightbox-figure" onClick={(event) => event.stopPropagation()}>
        <img src={photo.url} alt={photo.taskTitle || 'תמונת משימה'} />
        <figcaption>
          {photo.sectionTitle ? <span>{photo.sectionTitle}</span> : null}
          <strong>{photo.taskTitle || 'תמונה'}</strong>
        </figcaption>
      </figure>
    </div>
  );
}
