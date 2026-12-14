
import type { Config } from "tailwindcss";

export default {
	darkMode: ["class"],
	content: [
		"./pages/**/*.{ts,tsx}",
		"./components/**/*.{ts,tsx}",
		"./app/**/*.{ts,tsx}",
		"./src/**/*.{ts,tsx}",
	],
	prefix: "",
	theme: {
		container: {
			center: true,
			padding: '2rem',
			screens: {
				'2xl': '1600px'
			}
		},
		extend: {
			colors: {
				border: 'hsl(var(--border))',
				input: 'hsl(var(--input))',
				ring: 'hsl(var(--ring))',
				background: 'hsl(var(--background))',
				foreground: 'hsl(var(--foreground))',
				primary: {
					DEFAULT: 'hsl(var(--primary))',
					foreground: 'hsl(var(--primary-foreground))'
				},
				secondary: {
					DEFAULT: 'hsl(var(--secondary))',
					foreground: 'hsl(var(--secondary-foreground))'
				},
				destructive: {
					DEFAULT: 'hsl(var(--destructive))',
					foreground: 'hsl(var(--destructive-foreground))'
				},
				muted: {
					DEFAULT: 'hsl(var(--muted))',
					foreground: 'hsl(var(--muted-foreground))'
				},
				accent: {
					DEFAULT: 'hsl(var(--accent))',
					foreground: 'hsl(var(--accent-foreground))'
				},
				popover: {
					DEFAULT: 'hsl(var(--popover))',
					foreground: 'hsl(var(--popover-foreground))'
				},
				card: {
					DEFAULT: 'hsl(var(--card))',
					foreground: 'hsl(var(--card-foreground))'
				},
				sidebar: {
					DEFAULT: 'hsl(var(--sidebar-background))',
					foreground: 'hsl(var(--sidebar-foreground))',
					primary: 'hsl(var(--sidebar-primary))',
					'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
					accent: 'hsl(var(--sidebar-accent))',
					'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
					border: 'hsl(var(--sidebar-border))',
					ring: 'hsl(var(--sidebar-ring))'
				},
                // Rebuild Phase 3 tokens (docs/rebuild/mockups). The old navy #1F4690 is retired:
                // brand.primary now maps to graphite so older components follow the new palette.
                mh: {
                    sheet: "#FFFFFF",
                    paper: "#F8FAFC",
                    desk: "#F1F5F9",
                    graphite: "#0F172A", // navy ink (redesign 14 Dec 2026)
                    slate: "#334155",
                    turq: "#38BDF8",     // annotation on dark grounds
                    teal: "#0369A1",     // links, focus, active states
                    tint: "#E0F2FE",
                    action: "#0369A1",   // quote actions; white text on it
                    rule: "#E2E8F0",
                    "rule-strong": "#CBD5E1",
                    control: "#7C8BA0",
                    muted: "#475569",
                    ok: "#047857",
                    warn: "#B45309",
                    problem: "#B91C1C",
                    info: "#0369A1",
                },
                brand: {
                    primary: "#0F172A", // navy ink
                    secondary: "#334155",
                    accent: "#0369A1", // CTA blue
                    dark: "#1D1D1D", // Dark gray/almost black
                    light: "#F5F7FA", // Light gray
                    muted: "#6C757D" // Medium gray
                }
			},
			fontFamily: {
				sans: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
				display: ['"Plus Jakarta Sans Variable"', '"Plus Jakarta Sans"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
				mono: ['"Fira Code Variable"', '"Fira Code"', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
			},
			borderRadius: {
				lg: 'var(--radius)',
				md: 'calc(var(--radius) - 2px)',
				sm: 'calc(var(--radius) - 4px)'
			},
			keyframes: {
				'accordion-down': {
					from: {
						height: '0'
					},
					to: {
						height: 'var(--radix-accordion-content-height)'
					}
				},
				'accordion-up': {
					from: {
						height: 'var(--radix-accordion-content-height)'
					},
					to: {
						height: '0'
					}
				},
                'fade-in': {
                    '0%': { 
                        opacity: '0',
                        transform: 'translateY(10px)'
                    },
                    '100%': { 
                        opacity: '1',
                        transform: 'translateY(0)'
                    },
                },
                'fade-right': {
                    '0%': { 
                        opacity: '0',
                        transform: 'translateX(-20px)'
                    },
                    '100%': { 
                        opacity: '1',
                        transform: 'translateX(0)'
                    },
                },
			},
			animation: {
				'accordion-down': 'accordion-down 0.2s ease-out',
				'accordion-up': 'accordion-up 0.2s ease-out',
                'fade-in': 'fade-in 0.5s ease-out forwards',
                'fade-right': 'fade-right 0.5s ease-out forwards',
			}
		}
	},
	plugins: [
		require("tailwindcss-animate"),
		require("@tailwindcss/typography"),
	],
} satisfies Config;
