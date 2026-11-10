/** Shown where a list will be, while there is nothing to list. */
export function EmptyState({
  title,
  children,
}: {
  readonly title: string;
  readonly children: string;
}) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      <p>{children}</p>
    </div>
  );
}
