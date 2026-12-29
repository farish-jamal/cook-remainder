import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, Linking, Platform, Pressable, ScrollView, Share,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { File, Paths } from 'expo-file-system';
import {
  addDays, dateFor, draftFor, isYouTubeLink, keyFor, mealFor, menus,
  reminderDates, upcomingDate, upcomingMeal,
} from './menus';

const channelId = 'meal-alert-v2';
const sound = 'meal_alert.wav';
const category = 'meal-draft';
const planFile = new File(Paths.document, 'meal-plan.json');
const legacyFile = new File(Paths.document, 'meal-edits.json');
const initialPlan = { enabled: false, edits: {}, servings: {}, skipped: {} };
const actionOptions = { opensAppToForeground: true };

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function openWhatsApp(text) {
  try {
    await Linking.openURL('whatsapp://send?text=' + encodeURIComponent(text));
  } catch {
    await Share.share({ message: text }, { dialogTitle: 'Share meal menu' });
  }
}

function isMealReminder(identifier) {
  return identifier.startsWith('meal-reminder-');
}

function isSnooze(identifier) {
  return identifier.startsWith('meal-snooze-');
}

function dateLabel(date) {
  return date.toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' });
}

function contentFor(index, key, plan, timestamp) {
  return {
    title: menus[index][0] + ' ka menu',
    body: draftFor(index, plan.edits, plan.servings[key]),
    data: { mealIndex: index, mealDate: key, timestamp },
    categoryIdentifier: category,
    sound,
  };
}

async function setUpNotifications(request = false) {
  await Notifications.setNotificationChannelAsync(channelId, {
    name: '11 PM meal reminders',
    importance: Notifications.AndroidImportance.HIGH,
    sound,
    vibrationPattern: [0, 250, 180, 250],
  });
  await Notifications.setNotificationCategoryAsync(category, [
    { identifier: 'open-whatsapp', buttonTitle: 'Open WhatsApp', options: actionOptions },
    { identifier: 'snooze', buttonTitle: 'Snooze 15 min', options: actionOptions },
    { identifier: 'skip', buttonTitle: 'Skip meal reminder', options: actionOptions },
  ]);
  const current = await Notifications.getPermissionsAsync();
  return request && !current.granted ? Notifications.requestPermissionsAsync() : current;
}

async function scheduleAt(identifier, index, key, plan, timestamp) {
  await Notifications.scheduleNotificationAsync({
    identifier,
    content: contentFor(index, key, plan, timestamp),
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(timestamp), channelId },
  });
}

async function reconcileReminders(plan, force = false) {
  const existing = await Notifications.getAllScheduledNotificationsAsync();
  const byId = new Map(existing.map(item => [item.identifier, item]));
  const keep = new Set();
  const now = new Date();
  if (plan.enabled) {
    for (const { key, index, timestamp } of reminderDates(now, 112, plan.skipped)) {
      const identifier = 'meal-reminder-' + key;
      const previous = byId.get(identifier);
      const content = contentFor(index, key, plan, timestamp);
      if (force || previous?.content.data?.timestamp !== timestamp || previous?.content.body !== content.body) {
        await scheduleAt(identifier, index, key, plan, timestamp);
      }
      keep.add(identifier);
    }
    for (const { identifier, content } of existing) {
      if (!isSnooze(identifier)) continue;
      const { mealIndex, mealDate, timestamp } = content.data;
      if (plan.skipped[mealDate] || timestamp <= now.getTime()) continue;
      if (force || content.body !== contentFor(mealIndex, mealDate, plan, timestamp).body) {
        await scheduleAt(identifier, mealIndex, mealDate, plan, timestamp);
      }
      keep.add(identifier);
    }
  }
  for (const { identifier } of existing) {
    if ((isMealReminder(identifier) || isSnooze(identifier)) && !keep.has(identifier)) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
    }
  }
}

function displayError(error) {
  if (__DEV__) console.warn(error);
  Alert.alert('Could not update reminders', 'Reopen the app to retry and check that Android notifications are enabled.');
}

function Button({ title, onPress, secondary = false, disabled = false }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && styles.muted]}>
      <Text style={secondary ? styles.secondaryText : styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

function Reminders() {
  const [plan, setPlan] = useState(initialPlan);
  const [selectedKey, setSelectedKey] = useState(() => keyFor(upcomingMeal()));
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState(null);
  const [preview, setPreview] = useState(false);
  const [notice, setNotice] = useState('');
  const [activeReminderKey, setActiveReminderKey] = useState(null);
  const latest = useRef(initialPlan);
  const queue = useRef(Promise.resolve());
  const handledResponse = useRef(null);
  const returningFromAlarmSettings = useRef(false);
  const response = Notifications.useLastNotificationResponse();
  const selectedDate = dateFor(selectedKey);
  const index = selectedDate.getDay() - 1;
  const nextDate = upcomingMeal();
  const nextKey = keyFor(nextDate);

  function enqueue(task) {
    const result = queue.current.then(task);
    queue.current = result.catch(() => {});
    return result;
  }

  function store(next) {
    planFile.write(JSON.stringify(next));
    latest.current = next;
    setPlan(next);
  }

  async function changePlan(update, confirmation = '') {
    setBusy(true);
    try {
      await enqueue(async () => {
        const next = update(latest.current);
        store(next);
        await reconcileReminders(next);
      });
      setNotice(confirmation);
      return true;
    } catch (error) {
      displayError(error);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function toggleSkip(key) {
    const skipped = !latest.current.skipped[key];
    await changePlan(current => {
      const flags = { ...current.skipped };
      if (skipped) flags[key] = true;
      else delete flags[key];
      return { ...current, skipped: flags };
    }, (skipped ? 'Skipped reminder for ' : 'Restored reminder for ') + dateLabel(dateFor(key)) + '.');
  }

  async function snooze(mealIndex, key) {
    setBusy(true);
    try {
      await enqueue(async () => {
        const current = latest.current;
        if (current.skipped[key]) {
          setNotice('Restore this reminder before snoozing it.');
          return;
        }
        if (!(await setUpNotifications(true)).granted) {
          setNotice('Allow notifications in Android settings first.');
          return;
        }
        await scheduleAt('meal-snooze-' + key, mealIndex, key, current, Date.now() + 15 * 60 * 1000);
        setNotice('Reminder snoozed for 15 minutes.');
      });
    } catch (error) {
      displayError(error);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    enqueue(async () => {
      if (planFile.exists) {
        const saved = JSON.parse(await planFile.text());
        latest.current = { ...initialPlan, ...saved };
      } else {
        const existing = await Notifications.getAllScheduledNotificationsAsync();
        const edits = legacyFile.exists ? JSON.parse(await legacyFile.text()) : {};
        latest.current = { ...initialPlan, enabled: existing.some(item => isMealReminder(item.identifier)), edits };
        planFile.write(JSON.stringify(latest.current));
      }
      if (active) setPlan(latest.current);
      if (latest.current.enabled && (await setUpNotifications()).granted) {
        await reconcileReminders(latest.current);
      }
    }).catch(displayError).finally(() => { if (active) setReady(true); });

    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      const force = returningFromAlarmSettings.current;
      returningFromAlarmSettings.current = false;
      enqueue(async () => {
        if (latest.current.enabled && (await Notifications.getPermissionsAsync()).granted) {
          await reconcileReminders(latest.current, force);
        }
      }).catch(displayError);
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    const data = response?.notification.request.content.data;
    const mealIndex = data?.mealIndex;
    if (!ready || !Number.isInteger(mealIndex) || mealIndex < 0 || mealIndex >= menus.length ||
        handledResponse.current === response) return;
    handledResponse.current = response;
    const key = data.mealDate ?? keyFor(upcomingDate(mealIndex));
    setSelectedKey(key);
    setActiveReminderKey(key);
    setEditor(null);
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
    switch (response.actionIdentifier) {
      case 'open-whatsapp':
        openWhatsApp(draftFor(mealIndex, latest.current.edits, latest.current.servings[key])).catch(displayError);
        break;
      case 'snooze':
        snooze(mealIndex, key);
        break;
      case 'skip':
        if (!latest.current.skipped[key]) toggleSkip(key);
        break;
    }
  }, [ready, response]);

  async function toggleReminders() {
    if (latest.current.enabled) {
      await changePlan(current => ({ ...current, enabled: false }));
      return;
    }
    try {
      if (!(await setUpNotifications(true)).granted) {
        Alert.alert('Allow notifications', 'Enable app notifications in Android settings.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings().catch(displayError) },
        ]);
        return;
      }
      if (!await changePlan(current => ({ ...current, enabled: true }))) return;
      if (Platform.Version >= 31) {
        Alert.alert('Reminders enabled', 'Allow Alarms & reminders in Android settings for precise 11 PM timing.', [
          { text: 'Done', style: 'cancel' },
          { text: 'Alarm settings', onPress: () => {
            returningFromAlarmSettings.current = true;
            Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM').catch(error => {
              returningFromAlarmSettings.current = false;
              displayError(error);
            });
          } },
        ]);
      }
    } catch (error) {
      displayError(error);
    }
  }

  async function testReminder() {
    try {
      if (!(await setUpNotifications(true)).granted) {
        Alert.alert('Notifications are off', 'Allow notifications from Android settings first.');
        return;
      }
      await Notifications.scheduleNotificationAsync({
        content: contentFor(index, selectedKey, latest.current, Date.now()),
        trigger: { channelId },
      });
    } catch (error) {
      displayError(error);
    }
  }

  function selectDay(key) {
    setSelectedKey(key);
    setEditor(null);
    setPreview(false);
  }

  async function saveEditor() {
    if (editor.type === 'servings') {
      const fields = ['roti', 'paratha'];
      if (fields.some(field => editor[field] !== '' && !/^(0|[1-9]\d{0,2})$/.test(editor[field]))) {
        Alert.alert('Check servings', 'Enter a whole number from 0 to 999 or leave the field blank.');
        return;
      }
      const values = Object.fromEntries(fields.filter(field => editor[field] !== '').map(field => [field, Number(editor[field])]));
      if (await changePlan(current => ({
        ...current, servings: { ...current.servings, [selectedKey]: values },
      }), 'Servings saved for ' + dateLabel(selectedDate) + '.')) setEditor(null);
      return;
    }
    const meal = editor.meal.trim();
    const video = editor.video.trim();
    const prep = editor.prep.trim();
    if (!meal || !isYouTubeLink(video)) {
      Alert.alert('Check your changes', 'Enter a meal and either leave the recipe link blank or paste an HTTPS YouTube video link.');
      return;
    }
    if (await changePlan(current => ({
      ...current, edits: { ...current.edits, [index]: { meal, video, prep } },
    }), 'Weekly meal saved.')) setEditor(null);
  }

  const disabled = busy || !ready;
  const dayRows = menus.map(([day], i) => ({ day, i, date: upcomingDate(i) }))
    .sort((a, b) => a.date - b.date);
  const servings = plan.servings[selectedKey] ?? {};
  const draft = draftFor(index, plan.edits, servings);
  const isTomorrow = nextKey === keyFor(addDays(new Date(), 1));

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.layout}>
        <Text accessibilityRole="header" style={styles.heading}>Cook's meal reminders</Text>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>11 PM reminders</Text>
          <Text style={styles.detail}>Sunday to Friday | {plan.enabled ? 'Enabled' : 'Off'}</Text>
          <Button title={plan.enabled ? 'Turn off reminders' : 'Enable reminders'} onPress={toggleReminders} disabled={disabled} />
          <Button title={plan.skipped[nextKey] ? 'Restore next reminder' : isTomorrow ? 'Skip tomorrow' : 'Skip next reminder'}
            onPress={() => toggleSkip(nextKey)} secondary disabled={disabled} />
          <Button title="Send test notification" onPress={testReminder} secondary disabled={disabled} />
          {!!notice && <Text accessibilityLiveRegion="polite" style={styles.detail}>{notice}</Text>}
        </View>
        <View style={styles.card}>
          <Button title={preview ? 'Hide week preview' : 'Preview the week'} secondary onPress={() => setPreview(!preview)} />
          {preview && dayRows.map(({ day, i, date }) => {
            const key = keyFor(date);
            const overrides = plan.servings[key] ?? {};
            const entry = mealFor(i, plan.edits, overrides);
            return (
              <Pressable key={day} accessibilityRole="button" onPress={() => selectDay(key)} style={styles.weekRow}>
                <Text style={styles.secondaryText}>{dateLabel(date)}{plan.skipped[key] ? ' | Reminder skipped' : ''}</Text>
                <Text style={styles.draft}>{entry.meal}</Text>
                {!!Object.keys(overrides).length && <Text style={styles.detail}>Servings adjusted for this date</Text>}
                {!!entry.prep && <Text style={styles.detail}>Prep: {entry.prep}</Text>}
                {!!entry.video && <Text style={styles.detail}>{entry.video}</Text>}
              </Pressable>
            );
          })}
        </View>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>WhatsApp draft</Text>
          <View style={styles.days}>
            {menus.map(([day], i) => (
              <Pressable key={day} accessibilityRole="button" accessibilityLabel={day}
                accessibilityState={{ selected: index === i }}
                style={[styles.day, index === i && styles.selectedDay]}
                onPress={() => selectDay(keyFor(upcomingDate(i)))}>
                <Text style={index === i ? styles.buttonText : styles.secondaryText}>{day.slice(0, 3)}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.detail}>{dateLabel(selectedDate)}{plan.skipped[selectedKey] ? ' | Reminder skipped' : ''}</Text>
          <Text accessibilityLiveRegion="polite" style={styles.draft}>{draft}</Text>
          <Button title="Open WhatsApp" onPress={() => openWhatsApp(draft).catch(displayError)} disabled={disabled} />
          <Text style={styles.detail}>Choose your cook's group and confirm Send in WhatsApp.</Text>
          {activeReminderKey === selectedKey && (
            <Button title="Remind me in 15 minutes" secondary onPress={() => snooze(index, selectedKey)} disabled={disabled} />
          )}
          {editor ? (
            <View style={styles.editor}>
              {editor.type === 'servings' ? (
                <>
                  <Text style={styles.secondaryText}>Servings for {dateLabel(selectedDate)}</Text>
                  <Text style={styles.detail}>Leave a field blank to use the weekly meal's quantity.</Text>
                  {['roti', 'paratha'].map(field => (
                    <View key={field} style={styles.editor}>
                      <Text style={styles.secondaryText}>{field === 'roti' ? 'Rotis' : 'Parathas'}</Text>
                      <TextInput accessibilityLabel={field} style={styles.input} keyboardType="number-pad"
                        maxLength={3} value={editor[field]} onChangeText={value => setEditor(current => ({ ...current, [field]: value }))} />
                    </View>
                  ))}
                </>
              ) : (
                <>
                  <Text style={styles.secondaryText}>Weekly meal for {menus[index][0]}</Text>
                  <TextInput accessibilityLabel="Meal" style={styles.input} multiline maxLength={400}
                    value={editor.meal} onChangeText={meal => setEditor(current => ({ ...current, meal }))} />
                  <Text style={styles.secondaryText}>Prep notes (optional)</Text>
                  <TextInput accessibilityLabel="Prep notes" style={styles.input} multiline maxLength={280}
                    placeholder="Chole aaj raat bhigo dijiye" value={editor.prep}
                    onChangeText={prep => setEditor(current => ({ ...current, prep }))} />
                  <Text style={styles.secondaryText}>YouTube recipe link (optional)</Text>
                  <TextInput accessibilityLabel="YouTube recipe link" style={styles.input}
                    autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={500}
                    placeholder="https://youtu.be/..." value={editor.video}
                    onChangeText={video => setEditor(current => ({ ...current, video }))} />
                </>
              )}
              <Button title="Save changes" onPress={saveEditor} disabled={disabled} />
              <Button title="Cancel" onPress={() => setEditor(null)} secondary disabled={busy} />
            </View>
          ) : (
            <>
              <Button title="Adjust servings for this date" secondary disabled={disabled}
                onPress={() => setEditor({ type: 'servings', roti: String(servings.roti ?? ''), paratha: String(servings.paratha ?? '') })} />
              <Button title="Edit weekly meal, prep and link" secondary disabled={disabled}
                onPress={() => setEditor({ type: 'weekly', ...mealFor(index, plan.edits) })} />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return <SafeAreaProvider><Reminders /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f4e9' },
  layout: { width: '100%', maxWidth: 580, alignSelf: 'center', padding: 20, gap: 16 },
  heading: { fontSize: 35, fontFamily: 'serif', fontWeight: 'bold', color: '#15372a', marginVertical: 8 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#d9e2d6', borderRadius: 18, padding: 18, gap: 10 },
  sectionTitle: { color: '#15372a', fontSize: 20, fontWeight: '700' },
  detail: { color: '#426253', fontSize: 14, lineHeight: 20 },
  button: { backgroundColor: '#18583f', padding: 12, minHeight: 48, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15, textAlign: 'center' },
  secondary: { backgroundColor: '#e8efe6' },
  secondaryText: { color: '#15372a', fontWeight: '700', fontSize: 15 },
  muted: { opacity: 0.65 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  day: { backgroundColor: '#e8efe6', paddingHorizontal: 11, minHeight: 44, borderRadius: 8, justifyContent: 'center' },
  selectedDay: { backgroundColor: '#18583f' },
  editor: { gap: 8, marginTop: 8 },
  input: { borderWidth: 1, borderColor: '#81958a', borderRadius: 8, color: '#15372a', padding: 10, fontSize: 16 },
  draft: { color: '#15372a', fontSize: 17, lineHeight: 25, marginVertical: 5 },
  weekRow: { paddingVertical: 10, borderBottomColor: '#d9e2d6', borderBottomWidth: 1 },
});
