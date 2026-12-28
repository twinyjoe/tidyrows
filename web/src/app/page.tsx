export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">TidyRows</h1>
      <p className="text-lg">
        Upload a messy CSV, see what is wrong with it, fix it, and download a
        clean copy.
      </p>
      <p className="text-muted-foreground">
        This app is still being built. There is nothing to try yet.
      </p>
    </main>
  );
}
