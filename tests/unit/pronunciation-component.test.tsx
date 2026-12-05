// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Pronunciation } from "@/components/pronunciation/pronunciation";
import { ToneContours } from "@/components/pronunciation/tone-contours";

afterEach(() => {
  cleanup();
  // @ts-expect-error test cleanup of the stubbed API
  delete window.speechSynthesis;
  vi.unstubAllGlobals();
});

function stubSpeech(voices: { lang: string; name: string; voiceURI: string }[]) {
  const speak = vi.fn();
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      getVoices: () => voices,
      speak,
      cancel: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      lang = "";
      voice: unknown = null;
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    },
  );
  return speak;
}

describe("Pronunciation (V3 C)", () => {
  it("shows nothing without a recording or a Mandarin voice: audio never blocks learning", () => {
    const { container } = render(<Pronunciation text="好" label="Listen to hǎo" />);
    expect(container.innerHTML).toBe("");
    stubSpeech([{ lang: "en-US", name: "English", voiceURI: "en" }]);
    const again = render(<Pronunciation text="好" label="Listen to hǎo" />);
    expect(again.container.innerHTML).toBe("");
  });

  it("labels the device voice as synthetic and speaks only when asked", async () => {
    const speak = stubSpeech([{ lang: "zh-CN", name: "Tingting", voiceURI: "tt" }]);
    await act(async () => {
      render(<Pronunciation text="好" label="Listen to hǎo" />);
    });
    expect(speak).not.toHaveBeenCalled();
    expect(screen.getByText(/computer voice \(Tingting\), not a recording/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Listen to hǎo" }));
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0]![0]).toMatchObject({ text: "好", lang: "zh-CN" });
  });

  it("prefers a real recording and says so", () => {
    stubSpeech([{ lang: "zh-CN", name: "Tingting", voiceURI: "tt" }]);
    render(<Pronunciation text="你好" audioUrl="/audio/nihao.mp3" label="Listen to nǐ hǎo" />);
    expect(screen.getByLabelText("Listen to nǐ hǎo").tagName).toBe("AUDIO");
    expect(screen.getByText("Recording")).toBeTruthy();
  });
});

describe("ToneContours", () => {
  it("names each syllable's tone for screen readers", () => {
    render(<ToneContours pinyin="nǐ hǎo ma" />);
    const list = screen.getByRole("list", { name: "Tones" });
    expect(list.textContent).toContain("third tone");
    expect(list.textContent).toContain("neutral tone");
  });
});
