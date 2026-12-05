// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const submit = vi.fn<(input: unknown) => Promise<object>>(async () => ({}));
vi.mock("@/features/assessment/practice-check-actions", () => ({
  submitCheckAction: (input: unknown) => submit(input),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CheckForm } from "@/components/checks/check-form";

afterEach(cleanup);

const questions = [
  {
    kind: "meaning" as const,
    prompt: "好",
    promptIsHanzi: true,
    options: ["good", "big", "you", "small"].map((text) => ({ text, isHanzi: false })),
  },
  {
    kind: "tone" as const,
    prompt: "大",
    promptIsHanzi: true,
    options: ["1st", "2nd", "3rd", "4th"].map((text) => ({ text, isHanzi: false })),
  },
];

describe("CheckForm (V3 D)", () => {
  it("groups each question's options as labelled radios and submits indexes only", async () => {
    render(<CheckForm checkId="c1" questions={questions} secondsLeft={null} />);
    expect(screen.getAllByRole("group")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Submit (2 unanswered)" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText("good"));
    expect(screen.getByRole("button", { name: "Submit (1 unanswered)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Submit/ }));
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledWith({ checkId: "c1", answers: [0, null] });
  });

  it("shows the time left for a timed check", () => {
    render(<CheckForm checkId="c2" questions={questions} secondsLeft={95} />);
    expect(screen.getByText("Time left: 1:35")).toBeTruthy();
  });
});
