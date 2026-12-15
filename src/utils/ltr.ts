/** Keeps number pairs such as "2 / 604" from reading backwards in right-to-left text. */
export const ltr = (text: string) => `⁦${text}⁩`;
