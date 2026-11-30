import z from "zod";

export const profileSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  phone: z.string(),
});

export type ProfileFormValues = z.infer<typeof profileSchema>;
