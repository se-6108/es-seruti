interface VerityLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showTagline?: boolean;
}

/**
 * Custom geometric Es Serut-I (shaved ice bowl) emblem —
 * clean, high-contrast, refreshing glacier cyan & BPS blue palette.
 */
export function VerityLogo({
  size = 'md',
  showWordmark = true,
  showTagline = false,
}: VerityLogoProps) {
  const iconDim =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const textSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0`}
        aria-hidden="true"
      >
        {/* Crisp Glacier Rounded Square Tile */}
        <rect
          width="40"
          height="40"
          rx="11"
          fill="#0284C7"
        />
        {/* Spoon sticking out top-right */}
        <path
          d="M27.2 14.5L31.4 8.6"
          stroke="#BAE6FD"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Fluffy Shaved Ice Mountain Dome */}
        <path
          d="M9.5 22C9.5 14.8 14.2 9.5 20 9.5C25.8 9.5 30.5 14.8 30.5 22H9.5Z"
          fill="#FFFFFF"
        />
        {/* Refreshing Blue-Cyan Syrup Drip Over Ice */}
        <path
          d="M12.3 15.2C14.1 11.8 16.9 9.5 20 9.5C23.1 9.5 25.9 11.8 27.7 15.2C26.4 16.4 25.2 15.2 24 16.4C22.8 17.6 21.3 15.6 20 16.8C18.7 18 17.2 15.6 16 16.4C14.8 17.2 13.6 16.4 12.3 15.2Z"
          fill="#38BDF8"
        />
        {/* Shaved Ice Flake Highlights */}
        <circle cx="15.5" cy="19.3" r="1" fill="#BAE6FD" />
        <circle cx="23.8" cy="19.1" r="1" fill="#BAE6FD" />
        {/* Clean Minimal Bowl */}
        <path
          d="M8.5 22H31.5L28.7 28.4C28.1 29.7 26.8 30.5 25.4 30.5H14.6C13.2 30.5 11.9 29.7 11.3 28.4L8.5 22Z"
          fill="#0369A1"
          stroke="#E0F2FE"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        {/* Bowl Base */}
        <path
          d="M15.5 32.5H24.5"
          stroke="#E0F2FE"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>

      {showWordmark && (
        <span className="flex flex-col leading-tight min-w-0">
          <span
            className={`${textSize} font-bold tracking-tight text-slate-900 dark:text-white leading-none`}
          >
            Es Serut<span className="text-[#0284C7] dark:text-cyan-400">-I</span>
          </span>
          {showTagline && (
            <span className="text-[10px] sm:text-[11px] italic font-normal text-slate-500 dark:text-slate-400 mt-1 truncate max-w-[220px] sm:max-w-[340px] md:max-w-none">
              &ldquo;Data Anomali Bikin Darah Tinggi? Ngadem Dulu di Es Serut-I&rdquo;
            </span>
          )}
        </span>
      )}
    </span>
  );
}
