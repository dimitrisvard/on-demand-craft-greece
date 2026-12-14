import React from 'react';
import { Link } from 'react-router-dom';

type Variant = 'action' | 'outline';

interface Props {
  to?: string;
  href?: string;
  variant?: Variant;
  size?: 'md' | 'sm';
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
}

/** Blue "action" (white text) is for quote actions and the main action of a view; "outline" is the white secondary. */
export function MhButton({ to, href, variant = 'action', size = 'md', children, className = '', onClick, type = 'button', disabled }: Props) {
  const cls = `mh-btn mh-btn-${variant}${size === 'sm' ? ' mh-btn-sm' : ''} ${className}`.trim();
  if (to) return <Link to={to} className={cls} onClick={onClick}>{children}</Link>;
  if (href) return <a href={href} className={cls} onClick={onClick}>{children}</a>;
  return <button type={type} className={cls} onClick={onClick} disabled={disabled}>{children}</button>;
}
