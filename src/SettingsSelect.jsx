import React from 'react';

// Keep native pickers, labels and keyboard navigation. The same decorative
// chevron is used for settings, workout editing and import decisions.
export function SettingsSelect({children, ...props}) {
  return <span className="settings-select">
    <select {...props}>{children}</select>
    <i className="disclosure-chevron" aria-hidden="true" />
  </span>;
}
