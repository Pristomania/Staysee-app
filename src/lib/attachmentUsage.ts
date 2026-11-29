import { parseAttachmentAllowance, type AttachmentAllowance } from '../../supabase/functions/_shared/attachmentAllowance';
import { supabase } from './supabase';

/** The person's own pictures and files of the period; null when it cannot be read (the server decides then). */
export async function fetchAttachmentUsage(): Promise<AttachmentAllowance | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_attachment_usage');
    return error ? null : parseAttachmentAllowance(data);
  } catch {
    return null;
  }
}
