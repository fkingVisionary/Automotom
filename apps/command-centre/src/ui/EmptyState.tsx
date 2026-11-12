import { Icon, type IconName } from "./Icon.js";

/** Says that there is nothing to show yet, and why. */
export function EmptyState({
  title,
  children,
  icon = "empty",
}: {
  readonly title: string;
  readonly children: string;
  readonly icon?: IconName;
}) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} />
      </span>
      <p className="empty__title">{title}</p>
      <p>{children}</p>
    </div>
  );
}
