// Original line drawing of a panther head (not the GSU logo: this is an unofficial project).
export function Panther({ className = '', strokeWidth = 1.6 }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 10.4 L8.8 6.7 Q8.5 5.3 9.8 5.8 L13.3 8.3 Q16 7.5 18.7 8.3 L22.2 5.8 Q23.5 5.3 23.2 6.7 L22 10.4 C24.8 12.6 25.9 15.4 25.4 17.8 C24.7 21.8 20.3 25.4 16 25.6 C11.7 25.4 7.3 21.8 6.6 17.8 C6.1 15.4 7.2 12.6 10 10.4 Z" />
      <path
        d="M10.2 14.3 Q12.5 13.4 14.2 15.4 Q11.9 15.9 10.2 14.3 Z M21.8 14.3 Q19.5 13.4 17.8 15.4 Q20.1 15.9 21.8 14.3 Z"
        fill="currentColor"
        strokeWidth="0.9"
      />
      <path d="M14.8 16.6 L15.2 18.9 M17.2 16.6 L16.8 18.9" />
      <path d="M14.7 19.1 H17.3 L16 20.5 Z" fill="currentColor" />
      <path d="M16 20.5 V21.4 M13.7 21.6 Q14.9 22.8 16 21.4 Q17.1 22.8 18.3 21.6" />
    </svg>
  );
}
