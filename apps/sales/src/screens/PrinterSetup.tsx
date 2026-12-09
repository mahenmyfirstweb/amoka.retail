/**
 * "Connect printer" wizard: one button finds the printer by itself, prints a test slip and asks
 * whether it came out. Tries the paired-Bluetooth list (classic printers), then a nearby BLE search,
 * and explains pairing / Bluetooth / permission problems in plain steps.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Bluetooth, CheckCircle2, Printer, Settings2, Smartphone } from 'lucide-react';
import {
  bluetoothSupported, connectPrinter, connectSerialPrinter, forgetPrinter, paperWidth, printTestSlip,
  serialSupported, setPaperWidth, setPrintMode,
} from '../lib/printer';
import { TopBar } from '../ui';

type Step = 'start' | 'working' | 'testing' | 'didPrint' | 'notPaired' | 'btOff' | 'permission' | 'unsupported' | 'paper' | 'done' | 'failed';
type Method = 'serial' | 'ble';

const BT_SETTINGS = 'intent:#Intent;action=android.settings.BLUETOOTH_SETTINGS;end';

export default function PrinterSetup() {
  const nav = useNavigate();
  const [step, setStep] = useState<Step>(serialSupported() || bluetoothSupported() ? 'start' : 'unsupported');
  const [method, setMethod] = useState<Method | null>(null);
  const [tried, setTried] = useState<Method[]>([]);
  const [paper, setPaper] = useState(paperWidth());

  /** The other method to try when one did not work. */
  const nextMethod = (done: Method[]): Method | null => {
    if (serialSupported() && !done.includes('serial')) return 'serial';
    if (bluetoothSupported() && !done.includes('ble')) return 'ble';
    return null;
  };

  async function connect(m: Method) {
    setMethod(m);
    setStep('working');
    try {
      if (m === 'serial') await connectSerialPrinter();
      else await connectPrinter();
      await test();
    } catch (e) {
      const err = e as Error;
      const done = [...tried, m];
      setTried(done);
      if (err.message === 'BLUETOOTH_OFF') return setStep('btOff');
      if (err.name === 'SecurityError') return setStep('permission');
      // Chooser closed or the printer was not in it.
      if (m === 'serial') return setStep('notPaired');
      const next = nextMethod(done);
      setStep(next ? 'notPaired' : 'failed');
    }
  }

  async function test() {
    setStep('testing');
    try {
      await printTestSlip();
      setStep('didPrint');
    } catch {
      setStep('didPrint'); // still ask: some printers print but report an error
    }
  }

  function notPrinted() {
    const done = method && !tried.includes(method) ? [...tried, method] : tried;
    setTried(done);
    forgetPrinter();
    const next = nextMethod(done);
    if (next) connect(next);
    else setStep('failed');
  }

  function start() {
    setTried([]);
    connect(serialSupported() ? 'serial' : 'ble');
  }

  const Big = ({ children, onClick, tone = 'primary' }: { children: React.ReactNode; onClick: () => void; tone?: 'primary' | 'gold' | 'plain' }) => (
    <button className={`${tone === 'gold' ? 'btn-gold' : tone === 'plain' ? 'btn-secondary' : 'btn-primary'} w-full py-4 text-base`} onClick={onClick}>{children}</button>
  );
  const Steps = ({ items }: { items: React.ReactNode[] }) => (
    <ol className="space-y-3">
      {items.map((t, i) => (
        <li key={i} className="flex gap-3 text-sm text-ink-700">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-gold-300">{i + 1}</span>
          <span className="pt-1">{t}</span>
        </li>
      ))}
    </ol>
  );

  return (
    <div className="pb-8">
      <TopBar title="Connect printer" back="/more" />
      <div className="space-y-4 p-4">
        {step === 'start' && (
          <>
            <div className="card flex flex-col items-center p-6 text-center">
              <div className="mb-3 flex h-20 w-20 items-center justify-center rounded-full bg-gold-50 text-gold-600"><Printer size={40} /></div>
              <div className="text-lg font-semibold text-ink-900">Let's connect your printer</div>
              <div className="mt-1 text-sm text-ink-500">It takes less than a minute.</div>
            </div>
            <div className="card p-4">
              <Steps items={[
                <>Switch the printer <b>ON</b> and put paper in.</>,
                <>Keep it <b>near this phone</b>.</>,
                <>Turn on <b>Bluetooth</b> on the phone.</>,
              ]} />
            </div>
            <Big onClick={start}><Bluetooth size={19} /> Find my printer</Big>
          </>
        )}

        {step === 'working' && (
          <div className="card p-6 text-center">
            <Bluetooth size={40} className="mx-auto mb-3 animate-pulse text-brand-700" />
            <div className="font-semibold text-ink-900">{method === 'serial' ? 'Pick your printer from the list' : 'Searching for printers nearby…'}</div>
            <div className="mt-1 text-sm text-ink-500">{method === 'serial' ? 'A list of Bluetooth devices opens — tap your printer, then Connect.' : 'Wait a few seconds for the printer name to appear, tap it, then Pair.'}</div>
          </div>
        )}

        {step === 'testing' && (
          <div className="card p-6 text-center">
            <Printer size={40} className="mx-auto mb-3 animate-pulse text-brand-700" />
            <div className="font-semibold text-ink-900">Printing a test slip…</div>
          </div>
        )}

        {step === 'didPrint' && (
          <>
            <div className="card p-6 text-center">
              <Printer size={40} className="mx-auto mb-3 text-brand-700" />
              <div className="text-lg font-semibold text-ink-900">Did a test slip come out?</div>
              <div className="mt-1 text-sm text-ink-500">It says "Printer connected".</div>
            </div>
            <Big tone="gold" onClick={() => setStep('paper')}><CheckCircle2 size={19} /> Yes, it printed</Big>
            <Big tone="plain" onClick={notPrinted}>No, nothing printed</Big>
            <button className="w-full text-center text-sm font-semibold text-gold-700" onClick={test}>Print the test again</button>
          </>
        )}

        {step === 'notPaired' && (
          <>
            <div className="card p-5">
              <div className="mb-1 text-lg font-semibold text-ink-900">Pair the printer with the phone (one time)</div>
              <div className="mb-4 text-sm text-ink-500">The printer was not in the list. Pair it once in the phone's Bluetooth settings:</div>
              <Steps items={[
                <>Tap <b>Open Bluetooth settings</b> below.</>,
                <>Tap <b>Pair new device</b>, then tap the printer's name (often like <b>MPT-II, XP-P323B, BlueTooth Printer, RPP02</b>).</>,
                <>If it asks for a PIN, type <b>0000</b> (or <b>1234</b>).</>,
                <>Come back to this app and tap <b>Find my printer</b>.</>,
              ]} />
            </div>
            <Big tone="plain" onClick={() => { location.href = BT_SETTINGS; }}><Settings2 size={19} /> Open Bluetooth settings</Big>
            <Big onClick={start}><Bluetooth size={19} /> Find my printer</Big>
            {bluetoothSupported() && serialSupported() && (
              <button className="w-full text-center text-sm font-semibold text-gold-700" onClick={() => connect('ble')}>Printer still not listed? Search nearby printers</button>
            )}
          </>
        )}

        {step === 'btOff' && (
          <>
            <div className="card p-5">
              <div className="mb-3 text-lg font-semibold text-ink-900">Bluetooth is off</div>
              <Steps items={[<>Swipe down from the top of the screen.</>, <>Tap the <b>Bluetooth</b> icon to turn it on.</>, <>Come back and tap <b>Try again</b>.</>]} />
            </div>
            <Big onClick={start}>Try again</Big>
          </>
        )}

        {step === 'permission' && (
          <>
            <div className="card p-5">
              <div className="mb-3 text-lg font-semibold text-ink-900">Allow Bluetooth for Chrome</div>
              <Steps items={[
                <>Open phone <b>Settings → Apps → Chrome → Permissions</b>.</>,
                <>Allow <b>Nearby devices</b> and <b>Location</b>.</>,
                <>Come back and tap <b>Try again</b>.</>,
              ]} />
            </div>
            <Big onClick={start}>Try again</Big>
          </>
        )}

        {step === 'paper' && (
          <>
            <div className="card p-5 text-center">
              <div className="text-lg font-semibold text-ink-900">Which paper roll does it use?</div>
              <div className="mt-1 text-sm text-ink-500">Look at the paper width.</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {([[58, 'Small', '5.8 cm'], [80, 'Big', '8 cm']] as const).map(([w, l, cm]) => (
                <button key={w} className={`rounded-2xl p-5 text-center ring-2 ${paper === w ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-ink-100'}`} onClick={() => { setPaperWidth(w); setPaper(w); }}>
                  <div className="text-2xl font-bold">{w} mm</div><div className="text-xs opacity-80">{l} · {cm}</div>
                </button>
              ))}
            </div>
            <Big tone="gold" onClick={() => setStep('done')}>Continue</Big>
          </>
        )}

        {step === 'done' && (
          <>
            <div className="card flex flex-col items-center p-6 text-center">
              <CheckCircle2 size={56} className="mb-3 text-emerald-600" />
              <div className="text-lg font-semibold text-ink-900">Printer is ready</div>
              <div className="mt-1 text-sm text-ink-500">Invoices and receipts now print on it. The app remembers it.</div>
            </div>
            <Big onClick={() => nav(-1)}>Done</Big>
          </>
        )}

        {step === 'failed' && (
          <>
            <div className="card p-5">
              <div className="mb-2 text-lg font-semibold text-ink-900">Could not print yet</div>
              <Steps items={[
                <>Check the printer is <b>on</b>, has <b>paper</b>, and the battery is charged.</>,
                <>Make sure it is <b>not connected to another phone</b> (switch it off and on).</>,
                <>Pair it in phone <b>Bluetooth settings</b>, then try again.</>,
              ]} />
            </div>
            <Big onClick={start}>Try again</Big>
            <Big tone="plain" onClick={() => { location.href = BT_SETTINGS; }}><Settings2 size={19} /> Open Bluetooth settings</Big>
            <button className="w-full text-center text-sm font-semibold text-gold-700" onClick={() => { setPrintMode('rawbt'); nav('/more'); }}>Use the RawBT app instead (works with every printer)</button>
            <button className="w-full text-center text-sm text-ink-500" onClick={() => { setPrintMode('system'); nav('/more'); }}>Use the phone print screen</button>
          </>
        )}

        {step === 'unsupported' && (
          <>
            <div className="card p-5">
              <Smartphone size={36} className="mb-2 text-brand-700" />
              <div className="mb-2 text-lg font-semibold text-ink-900">Use Chrome on Android</div>
              <div className="text-sm text-ink-600">Bluetooth printers connect from <b>Google Chrome on an Android phone</b>. Update Chrome from Play Store and open the app in Chrome. On iPhone, the phone print screen is used.</div>
            </div>
            <Big tone="plain" onClick={() => { setPrintMode('system'); nav('/more'); }}>Use the phone print screen</Big>
          </>
        )}
      </div>
    </div>
  );
}
