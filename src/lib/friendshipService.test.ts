import { beforeEach, describe, expect, it, vi } from 'vitest';
const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));
vi.mock('../store/saveQueue', () => ({ bounded: (value: unknown) => Promise.resolve(value) }));
import { sendFriendRequest, respondFriendRequest, removeFriendship, friendshipErrorMessage } from './friendshipService';

describe('secure friendship RPC service', () => {
  beforeEach(() => rpc.mockReset());
  it('normalizes email and uses only the send RPC', async () => {
    rpc.mockResolvedValue({ data: 'request-id', error: null });
    await sendFriendRequest(' A@Example.Test ');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_send_friend_request', { p_email: 'a@example.test' });
  });
  it('sends explicit recipient response', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await respondFriendRequest('request-id', 'accepted');
    expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_respond_friend_request', { p_request_id: 'request-id', p_status: 'accepted' });
  });
  it('uses the removal RPC and rejects false responses', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    await expect(removeFriendship('request-id')).rejects.toThrow();
    expect(rpc).toHaveBeenCalledExactlyOnceWith('fairshare_remove_friendship', { p_friendship_id: 'request-id' });
  });
  it('does not expose raw backend errors', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '23505', message: 'private details' } });
    try { await sendFriendRequest('a@example.test'); throw new Error('expected failure'); }
    catch (error) {
      expect(friendshipErrorMessage(error, 'en')).toBe('An invitation or friendship already exists.');
      expect(friendshipErrorMessage(error, 'vi')).not.toContain('private details');
    }
  });
  it('rejects malformed success results', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(sendFriendRequest('a@example.test')).rejects.toThrow();
    await expect(respondFriendRequest('request-id', 'rejected')).rejects.toThrow();
  });
});
