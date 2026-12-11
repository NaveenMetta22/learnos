export default function NotFound({ gone, courseId, onHome, onCourse }: { gone?: boolean; courseId?: string; onHome: () => void; onCourse?: (id: string) => void }) {
  return (
    <div className="card narrow" role="status">
      <h1 className="h2">{gone ? "This course or lesson isn't here any more" : 'Page not found'}</h1>
      <p className="muted small">{gone ? 'It may have been deleted or moved to the archive.' : "That address isn't part of learnos."}</p>
      <div className="row">
        <button className="primary" onClick={onHome}>Go to my courses</button>
        {gone && courseId && onCourse && <button onClick={() => onCourse(courseId)}>Open the course</button>}
      </div>
    </div>
  )
}
