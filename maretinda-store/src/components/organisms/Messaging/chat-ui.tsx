import { cn } from '@/lib/utils'

import { initials } from './chat-client'

// Soft tints so two shops with the same initials still look different
const TINTS = [
	'bg-[#F1EBF8] text-[#432C63]',
	'bg-[#FFF1D1] text-[#6B4A00]',
	'bg-[#E3F4EC] text-[#1F5C40]',
	'bg-[#FDE7E1] text-[#7A2E1C]',
	'bg-[#E4EEFB] text-[#1F3F6B]',
]
const tint = (label: string) => TINTS[[...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length]

export function ChatAvatar({ label, support = false, size = 40 }: { label: string; support?: boolean; size?: 32 | 40 | 48 }) {
	return (
		<span
			aria-hidden
			style={{ width: size, height: size }}
			className={cn(
				'grid shrink-0 place-items-center rounded-full font-semibold ring-1 ring-inset ring-black/5',
				size === 32 ? 'text-[11px]' : 'text-sm',
				support ? 'bg-[#FFC533] text-[#432C63]' : tint(label)
			)}
		>
			{support ? 'M' : initials(label)}
		</span>
	)
}

const icon = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const BackIcon = () => (
	<svg {...icon} width={22} height={22}>
		<path d="M15 18l-6-6 6-6" />
	</svg>
)

export const CloseIcon = () => (
	<svg {...icon}>
		<path d="M18 6L6 18M6 6l12 12" />
	</svg>
)

export const SendIcon = () => (
	<svg {...icon}>
		<path d="M5 12h13M13 6l6 6-6 6" />
	</svg>
)

export const SearchIcon = () => (
	<svg {...icon} width={18} height={18}>
		<circle cx="11" cy="11" r="7" />
		<path d="M20 20l-3.5-3.5" />
	</svg>
)

export const BubblesIcon = ({ size = 28 }: { size?: number }) => (
	<svg {...icon} width={size} height={size} strokeWidth={1.6}>
		<path d="M21 11.5a7.5 7.5 0 01-11.2 6.5L4 19.5l1.5-4.6A7.5 7.5 0 1121 11.5z" />
		<path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" strokeWidth={2.4} />
	</svg>
)
