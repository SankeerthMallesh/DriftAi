import type { BotId } from '../types.ts'

/** First questions for an empty chat. A tap puts one in the box, so nothing is spent by accident. */
export const STARTERS: Record<BotId | 'auto', string[]> = {
  auto: ['How can I raise my profit this month?', 'Write a friendly post about our weekend special', 'What should I work on first?'],
  finance_bot: ['Am I keeping enough from each sale?', 'What happens if I raise prices 10%?', 'How many sales do I need to break even?'],
  analyst_bot: ['How do I test a new price fairly?', 'What happens if I raise prices 5%?', 'Which number should I watch each week?'],
  marketing_bot: ['Write an Instagram caption for a new product', 'How do I get customers without paying for ads?', 'Give me three ideas for a slow Tuesday'],
  ops_bot: ['How many people do I need on a busy day?', 'Make me a simple opening checklist', 'How do I cut the queue at lunch?'],
  risk_bot: ['How do I get ready for a slow month?', 'What happens if sales drop 20%?', 'What should I check before signing a lease?'],
  supply_chain_bot: ['Help me ask a supplier for a better price', 'What happens if my costs go up 10%?', 'How do I waste less stock?'],
  cx_bot: ['Help me reply to a bad review', 'How do I get more repeat customers?', 'Write a thank-you message for a regular'],
  cfo_bot: ['What is the one thing I should fix first?', 'Should I hire someone or wait?', 'Sum up how my business is doing'],
}
