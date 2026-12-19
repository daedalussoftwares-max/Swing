import { Alert, Linking } from 'react-native';

import { API_URL } from '@/lib/env';

/**
 * Public policy pages served by the backend (backend/serving/app/pkg/legal).
 * They live on the API host so they move with the server (Render now,
 * Oracle later) without an app update.
 */
export const LEGAL_URLS = {
  privacy: `${API_URL}/privacy`,
  terms: `${API_URL}/terms`,
  deleteAccount: `${API_URL}/delete-account`,
  childSafety: `${API_URL}/child-safety`,
} as const;

export const SUPPORT_EMAIL = 'daedalussoftwares@gmail.com';

/** Opens a policy page in the browser; shows the link if nothing can open it. */
export async function openLegalPage(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could not open the page', url);
  }
}
