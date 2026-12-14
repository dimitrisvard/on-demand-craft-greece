import { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import i18n from '@/i18n';
import type { TenantRole } from '@/types/tenant';

type UserRole = 'admin' | 'sales_rep' | 'production_manager' | 'customer' | 'supplier' | 'accountant' | 'partner_seller';

interface UserWithRole extends User {
  role?: UserRole;
  tenantRole?: TenantRole;
  tenantId?: string | null;
}

interface AuthContextType {
  user: UserWithRole | null;
  session: Session | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, firstName: string, lastName: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateProfile: (data: { firstName?: string; lastName?: string; }) => Promise<void>;
  hasRole: (role: UserRole | UserRole[]) => boolean;
  isAdmin: () => boolean;
  isPartner: () => boolean;
  isCustomer: () => boolean;
  isSuperAdmin: () => boolean;
  isTenantAdmin: () => boolean;
  getDefaultRoute: () => string;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Determine the correct landing page based on user role
function getRouteForRole(role?: UserRole): string {
  switch (role) {
    case 'admin':
    case 'sales_rep':
    case 'production_manager':
    case 'accountant':
      return '/dashboard';
    case 'partner_seller':
    case 'supplier':
      return '/partner/jobs';
    case 'customer':
      return '/customer/dashboard';
    default:
      // Unknown or no role — default to customer portal
      return '/customer/dashboard';
  }
}

export default function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserWithRole | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    const loadUserWithRoles = async (authUser: User) => {
      const [role, tenantRoleData] = await Promise.all([
        fetchUserRole(authUser.id),
        fetchTenantRole(authUser.id),
      ]);
      setUser({
        ...authUser,
        role,
        tenantRole: tenantRoleData.tenantRole,
        tenantId: tenantRoleData.tenantId,
      });
      setLoading(false);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        setSession(session);

        // A recovery link that Supabase Auth sent to another page (its Site URL, when /reset-password is not in
        // the redirect allow-list) still ends on the page that sets the new password.
        if (event === 'PASSWORD_RECOVERY' && window.location.pathname !== '/reset-password') {
          navigate('/reset-password', { replace: true });
        }

        if (session?.user) {
          loadUserWithRoles(session.user);
        } else {
          setUser(null);
          setLoading(false);
        }
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);

      if (session?.user) {
        loadUserWithRoles(session.user);
      } else {
        setUser(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
    // Subscribe once: navigate is only called with an absolute path, so the first render's function is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchUserRole = async (userId: string): Promise<UserRole | undefined> => {
    try {
      const { data, error } = await supabase
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw error;
      return data?.role as UserRole | undefined;
    } catch (error) {
      console.error("Error fetching user role:", error);
      return undefined;
    }
  };

  const fetchTenantRole = async (userId: string): Promise<{ tenantRole?: TenantRole; tenantId?: string | null }> => {
    try {
      const { data, error } = await supabase
        .from('user_tenant_roles')
        .select('role, tenant_id')
        .eq('user_id', userId)
        .maybeSingle();
      if (error && error.code !== 'PGRST116') throw error;
      return {
        tenantRole: data?.role as TenantRole | undefined,
        tenantId: data?.tenant_id,
      };
    } catch (error) {
      console.error("Error fetching tenant role:", error);
      return {};
    }
  };

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      throw error;
    }

    // Fetch user role + tenant role and navigate to the correct portal
    if (data.user) {
      const [role, tenantRoleData] = await Promise.all([
        fetchUserRole(data.user.id),
        fetchTenantRole(data.user.id),
      ]);
      setUser({ ...data.user, role, tenantRole: tenantRoleData.tenantRole, tenantId: tenantRoleData.tenantId });
      const targetRoute = getRouteForRole(role);
      navigate(targetRoute);
    }
  };

  const signUp = async (email: string, password: string, firstName: string, lastName: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          // Page language, kept in raw_user_meta_data so account e-mails use it (rebuild step i18n-emails).
          language: (i18n.language || 'en').split('-')[0],
        }
      }
    });

    if (error) {
      throw error;
    }

    // The database triggers auto-assign the 'customer' role and create the
    // customers row (handle_new_user_customer). The client-side insert is only
    // a fallback for environments where that trigger isn't installed yet, so
    // first check whether the row already exists to avoid duplicates.
    if (data.user) {
      try {
        const { data: existing } = await supabase
          .from('customers')
          .select('id')
          .eq('user_id', data.user.id)
          .limit(1);
        if (!existing || existing.length === 0) {
          const contactName = `${firstName} ${lastName}`.trim();
          await supabase.from('customers').insert({
            user_id: data.user.id,
            email,
            first_name: firstName,
            last_name: lastName,
            contact_name: contactName,
            company_name: contactName,
            status: 'active',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }
      } catch (insertError) {
        console.error('Failed to create customer record during signup:', insertError);
      }
    }

    toast({
      title: i18n.t('mh_auth_account_created', 'Account created'),
      description: i18n.t('mh_auth_toast_verify', 'Please check your e-mail to verify your account.'),
    });
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw error;
    }
    navigate('/login');
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      // ?lang= lets the reset e-mail use the page language (rebuild step i18n-emails); the auth surface keeps the query.
      redirectTo: `${window.location.origin}/reset-password?lang=${encodeURIComponent((i18n.language || 'en').split('-')[0])}`,
    });

    if (error) {
      throw error;
    }

    toast({
      title: i18n.t('mh_auth_check_inbox', 'Check your inbox'),
      description: i18n.t('mh_auth_toast_reset_text', 'Please check your e-mail to reset your password.'),
    });
  };

  const updateProfile = async (data: { firstName?: string; lastName?: string; }) => {
    if (!user) return;

    const { error } = await supabase.auth.updateUser({
      data: {
        first_name: data.firstName || user.user_metadata?.first_name,
        last_name: data.lastName || user.user_metadata?.last_name,
      },
    });

    if (error) {
      throw error;
    }

    toast({
      title: i18n.t('mh_auth_toast_profile_title', 'Profile updated'),
      description: i18n.t('mh_auth_toast_profile_text', 'Your profile details have been updated.'),
    });
  };

  const hasRole = (roleRequirement: UserRole | UserRole[]): boolean => {
    if (!user || !user.role) return false;

    if (Array.isArray(roleRequirement)) {
      return roleRequirement.includes(user.role);
    }

    return user.role === roleRequirement;
  };

  const isAdmin = (): boolean => {
    return hasRole(['admin', 'sales_rep', 'production_manager', 'accountant']);
  };

  const isPartner = (): boolean => {
    return hasRole(['partner_seller', 'supplier']);
  };

  const isCustomer = (): boolean => {
    return hasRole('customer') || (!user?.role && !!user);
  };

  const isSuperAdmin = (): boolean => {
    return user?.tenantRole === 'super_admin';
  };

  const isTenantAdmin = (): boolean => {
    return user?.tenantRole === 'tenant_admin';
  };

  const getDefaultRoute = (): string => {
    return getRouteForRole(user?.role);
  };

  return (
    <AuthContext.Provider value={{
      user,
      session,
      loading,
      signIn,
      signUp,
      signOut,
      resetPassword,
      updateProfile,
      hasRole,
      isAdmin,
      isPartner,
      isCustomer,
      isSuperAdmin,
      isTenantAdmin,
      getDefaultRoute,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
