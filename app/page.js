import { SoundWordleApp } from "@/components/sound-wordle-app";
import { dailyChallenge, effectOptions, instrumentOptions } from "@/data/game-data";

export default function Home() {
  return (
    <>
      <SoundWordleApp
        challenge={dailyChallenge}
        instruments={instrumentOptions}
        effects={effectOptions}
      />
      <a
        href="/lastlight/index.html"
        className="fixed bottom-4 right-4 z-50 rounded-full border border-orange-300/40 bg-black/80 px-4 py-2 text-sm font-semibold text-orange-100 shadow-lg backdrop-blur transition hover:bg-black hover:text-white"
      >
        Play LAST LIGHT &rarr;
      </a>
    </>
  );
}
