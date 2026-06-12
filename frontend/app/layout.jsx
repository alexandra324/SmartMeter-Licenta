import "../src/styles.css";

export const metadata = {
  title: "SmartMeter Console",
  description: "Dashboard pentru monitorizarea consumului de apa.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ro">
      <body>{children}</body>
    </html>
  );
}
