import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import ChangePasswordPage from './change-password/page';
import LoginPage from './login/page';
import SignupPage from './signup/page';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/'
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

// Submitted before React loads, a form without method="post" puts the password in the URL.
it.each([
  ['login', LoginPage],
  ['signup', SignupPage],
  ['change-password', ChangePasswordPage]
])('%s form posts when submitted before hydration', (_name, Page) => {
  const form = renderToStaticMarkup(<Page />).match(/<form[^>]*>/)?.[0];
  expect(form).toContain('method="post"');
});
