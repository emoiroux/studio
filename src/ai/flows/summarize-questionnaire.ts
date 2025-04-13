// This file is machine-generated - edit at your own risk!

'use server';

/**
 * @fileOverview Summarizes questionnaire responses to provide a security risk assessment.
 *
 * - summarizeQuestionnaire - A function that takes questionnaire responses and returns a risk assessment summary.
 * - SummarizeQuestionnaireInput - The input type for the summarizeQuestionnaire function.
 * - SummarizeQuestionnaireOutput - The return type for the summarizeQuestionnaire function.
 */

import {ai} from '@/ai/ai-instance';
import {z} from 'genkit';

const SummarizeQuestionnaireInputSchema = z.object({
  responses: z.record(z.string(), z.any()).describe('The questionnaire responses.'),
});
export type SummarizeQuestionnaireInput = z.infer<typeof SummarizeQuestionnaireInputSchema>;

const SummarizeQuestionnaireOutputSchema = z.object({
  summary: z.string().describe('A brief summary of the security risk assessment.'),
});
export type SummarizeQuestionnaireOutput = z.infer<typeof SummarizeQuestionnaireOutputSchema>;

export async function summarizeQuestionnaire(
  input: SummarizeQuestionnaireInput
): Promise<SummarizeQuestionnaireOutput> {
  return summarizeQuestionnaireFlow(input);
}

const summarizeQuestionnairePrompt = ai.definePrompt({
  name: 'summarizeQuestionnairePrompt',
  input: {
    schema: z.object({
      responses: z.record(z.string(), z.any()).describe('The questionnaire responses.'),
    }),
  },
  output: {
    schema: z.object({
      summary: z.string().describe('A brief summary of the security risk assessment.'),
    }),
  },
  prompt: `You are a security expert. Summarize the security risks based on the following questionnaire responses:\n\nResponses: {{{responses}}}\n\nProvide a brief, high-level security risk assessment. Focus on the most important vulnerabilities indicated by the responses.`,
});

const summarizeQuestionnaireFlow = ai.defineFlow<
  typeof SummarizeQuestionnaireInputSchema,
  typeof SummarizeQuestionnaireOutputSchema
>({
  name: 'summarizeQuestionnaireFlow',
  inputSchema: SummarizeQuestionnaireInputSchema,
  outputSchema: SummarizeQuestionnaireOutputSchema,
},
async input => {
  const {output} = await summarizeQuestionnairePrompt(input);
  return output!;
});

