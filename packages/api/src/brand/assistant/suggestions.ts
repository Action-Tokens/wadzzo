import { pageArea } from "@wadzzo/agent-contract";

/** Four starter questions for the page the person is on (docs/assistant). */
export function suggestionsFor(page: string | undefined, area: string): string[] {
  switch (page ? pageArea(page) : "map") {
    case "store":
      return [
        "Which of my store items sold best?",
        "How many copies of each item are left?",
        "Change the price of one of my items",
        "Which items can I gift to fans?",
      ];
    case "posts":
      return [
        "How many followers do I have?",
        "List my bounties",
        "How many posts have I made?",
        "Which of my pins were collected most this month?",
      ];
    case "events":
      return [
        "List my upcoming events",
        "Show my announcements",
        "Pin my latest announcement to the top",
        `Find upcoming events in ${area} this weekend`,
      ];
    case "reports":
    case "redeem":
      return [
        "How many of my pins were collected this month?",
        "How many rewards were redeemed?",
        "Which of my pins were collected most this month?",
        "How many QR scans did I get?",
      ];
    case "ai":
      return [
        "How many AI credits do I have left today?",
        "Which AI keys have I set up?",
        "Which of my pins were collected most this month?",
        `Find all public parks in ${area} and pin them`,
      ];
    case "map":
      return [
        `Find all public parks in ${area} and pin them`,
        "Which of my pins were collected most this month?",
        `Find upcoming events in ${area} this weekend`,
        "Show my pins that expire in the next 7 days",
      ];
    default:
      return [
        "How is my brand doing this month?",
        "List my store items",
        "How many AI credits do I have left today?",
        `Find all public parks in ${area} and pin them`,
      ];
  }
}
