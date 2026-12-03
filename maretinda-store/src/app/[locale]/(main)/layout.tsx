import { Chatbot, Footer, Header } from '@/components/organisms';

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<>
			<Header />
			{children}
			<Footer />
			<Chatbot />
		</>
	);
}
