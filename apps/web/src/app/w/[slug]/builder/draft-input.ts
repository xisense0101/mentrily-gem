const CATEGORIES = new Set(['general', 'software', 'cybersecurity', 'ai_ml', 'data_science', 'cloud_devops']);

export type DraftFormInput = {
  title: string;
  description: string;
  category: string;
};

/** Pure validation for untrusted Server Action form data. */
export function parseDraftForm(formData: FormData): DraftFormInput | null {
  const rawTitle = formData.get('title');
  const rawDescription = formData.get('description');
  const rawCategory = formData.get('category');
  if (typeof rawTitle !== 'string' || typeof rawDescription !== 'string' || typeof rawCategory !== 'string') {
    return null;
  }
  const title = rawTitle.trim();
  const description = rawDescription.trim();
  if (title.length < 1 || title.length > 160 || description.length > 4000 || !CATEGORIES.has(rawCategory)) {
    return null;
  }
  return { title, description, category: rawCategory };
}
