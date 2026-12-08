import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, Platform, Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ApiError, signup } from '@/api/client';
import { Box } from '@/components/ui/box';
import { Button, ButtonText } from '@/components/ui/button';
import { Heading } from '@/components/ui/heading';
import { Text as UIText } from '@/components/ui/text';
import { Accents, Type } from '@/constants/theme';
import { AuthField } from '@/components/auth-shell';
import { useRouteGuard } from '@/hooks/use-route-guard';
import { useTheme } from '@/hooks/use-theme';
import { toFriendlyError } from '@/lib/friendly-error';
import { useAuth } from '@/state/auth';

export default function SignupScreen() {
  const { signIn } = useAuth();
  const { redirect } = useRouteGuard();
  const theme = useTheme();
  const [role, setRole] = useState<'student' | 'teacher'>('student');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [classSection, setClassSection] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 6, tension: 60 }).start();
  }, [pop]);

  const submit = async () => {
    if (!name.trim()) {
      setError('Enter your name');
      return;
    }
    if (role === 'student' && !classSection.trim()) {
      setError('Enter your class section (e.g. 10A)');
      return;
    }
    if (role === 'teacher' && !inviteCode.trim()) {
      setError('Enter the teacher invite code from your school');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signup({
        full_name: name.trim(),
        email: email.trim(),
        password,
        role,
        class_section: role === 'student' ? classSection.trim() : undefined,
        teacher_invite_code: role === 'teacher' ? inviteCode.trim() : undefined,
      });
      await signIn(email.trim(), password);
      router.replace('/');
    } catch (e) {
      // API/network failures → friendly copy (API 4xx messages such as an
      // invalid invite code pass through); Supabase sign-in errors are already readable.
      const network = e instanceof Error && /network request failed|failed to fetch/i.test(e.message);
      setError(e instanceof ApiError || network ? toFriendlyError(e, 'Sign up failed') : e instanceof Error ? e.message : 'Sign up failed');
    } finally {
      setBusy(false);
    }
  };

  if (redirect) return <Redirect href={redirect} />;

  return (
    <LinearGradient colors={[theme.background, theme.backgroundElement]} style={{ flex: 1 }}>
      <SafeAreaView style={styles.safe}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <Animated.View style={[styles.head, { opacity: pop, transform: [{ translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }] }]}>
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/login'))}
                style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.6 }]}
                accessibilityRole="button"
                accessibilityLabel="Back to sign in"
              >
                <Ionicons name="chevron-back" size={22} color={theme.text} />
              </Pressable>
              <Heading className="text-3xl" style={Type.heading}>
                Create account
              </Heading>
            </Animated.View>

            <Box className="bg-card rounded-3xl p-5 gap-3">
              <Box className="flex-row gap-2.5 mb-1" accessibilityRole="radiogroup" accessibilityLabel="Account type">
                <Pressable
                  style={({ pressed }) => [styles.roleBtn, role === 'student' && { backgroundColor: theme.primary, borderColor: theme.primary }, pressed && { opacity: 0.8 }]}
                  onPress={() => setRole('student')}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: role === 'student' }}
                  accessibilityLabel="Student"
                >
                  <Ionicons name="school-outline" size={18} color={role === 'student' ? theme.onPrimary : theme.textSecondary} />
                  <UIText className={`font-semibold ${role === 'student' ? 'text-primary-foreground' : 'text-muted-foreground'}`} style={Type.bodySemi}>
                    Student
                  </UIText>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.roleBtn, role === 'teacher' && { backgroundColor: theme.primary, borderColor: theme.primary }, pressed && { opacity: 0.8 }]}
                  onPress={() => setRole('teacher')}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: role === 'teacher' }}
                  accessibilityLabel="Teacher"
                >
                  <Ionicons name="person-outline" size={18} color={role === 'teacher' ? theme.onPrimary : theme.textSecondary} />
                  <UIText className={`font-semibold ${role === 'teacher' ? 'text-primary-foreground' : 'text-muted-foreground'}`} style={Type.bodySemi}>
                    Teacher
                  </UIText>
                </Pressable>
              </Box>

              <AuthField
                label="Full name"
                value={name}
                onChangeText={setName}
                placeholder="full name"
                autoComplete="name"
                textContentType="name"
                autoCapitalize="words"
                returnKeyType="next"
              />
              <AuthField
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="email"
                autoComplete="email"
                textContentType="emailAddress"
                keyboardType="email-address"
                returnKeyType="next"
              />
              <AuthField
                label="Password"
                hint="At least 8 characters"
                password
                value={password}
                onChangeText={setPassword}
                placeholder="password (min 8 chars)"
                accessibilityLabel="Password, minimum 8 characters"
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="next"
              />
              {role === 'teacher' && (
                <AuthField
                  label="Teacher invite code"
                  hint="Provided by your school"
                  password
                  value={inviteCode}
                  onChangeText={setInviteCode}
                  placeholder="teacher invite code"
                  accessibilityLabel="Teacher invite code"
                  accessibilityHint="Provided by your school"
                  autoComplete="off"
                  returnKeyType="go"
                  onSubmitEditing={() => void submit()}
                />
              )}
              {role === 'student' && (
                <AuthField
                  label="Class section"
                  hint="For example 10A"
                  value={classSection}
                  onChangeText={setClassSection}
                  placeholder="class section (e.g. 10A)"
                  autoCapitalize="characters"
                  returnKeyType="go"
                  onSubmitEditing={() => void submit()}
                />
              )}

              {error && (
                <UIText accessibilityRole="alert" className="text-center text-danger-text text-sm" style={Type.body}>
                  {error}
                </UIText>
              )}

              <Button variant="default" size="lg" className="rounded-xl mt-1" onPress={submit} disabled={busy} accessibilityState={{ busy }}>
                {busy ? <ActivityIndicator color={theme.onPrimary} /> : <ButtonText style={Type.bodyBold}>Create account</ButtonText>}
              </Button>
            </Box>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = {
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { minWidth: 44, minHeight: 44, justifyContent: 'center' },
  roleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Accents.border,
    borderRadius: 12,
    paddingVertical: 12,
  },
} as const;
