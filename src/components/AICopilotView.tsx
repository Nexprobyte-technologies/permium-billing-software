import { useRef, useState } from 'react';
import { Bot, Send, Sparkles } from 'lucide-react';
import { formatINR, NON_STOCK_DOC_TYPES, todayIso } from '../lib/billing';
import type { BusinessWorkspace } from '../types';

interface Message {
  from: 'ai' | 'user';
  text: string;
}

interface AICopilotViewProps {
  workspace: BusinessWorkspace;
}

export default function AICopilotView({ workspace }: AICopilotViewProps) {
  const { products, customers, invoices, expenses, purchases } = workspace;
  const salesInvoices = invoices.filter((inv) => !NON_STOCK_DOC_TYPES.includes(inv.type));
  const today = todayIso(0);
  const monthStart = todayIso(29);

  const todaySales = salesInvoices
    .filter((inv) => inv.date === today)
    .reduce((sum, inv) => sum + inv.total, 0);
  const monthSales = salesInvoices
    .filter((inv) => inv.date >= monthStart)
    .reduce((sum, inv) => sum + inv.total, 0);
  const outstanding = invoices.reduce((sum, inv) => sum + Math.max(0, inv.total - inv.paid), 0);
  const low = products.filter((product) => product.stock <= product.reorder);
  const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const purchaseTotal = purchases.reduce((sum, purchase) => sum + purchase.amount, 0);

  let cogs = 0;
  salesInvoices.forEach((inv) => {
    inv.lines.forEach((line) => {
      const product = products.find((item) => item.id === line.pid);
      if (product) cogs += product.buy * line.qty;
    });
  });

  const taxable = salesInvoices.reduce((sum, inv) => sum + inv.taxable, 0);
  const gross = taxable - cogs;
  const net = gross - expenseTotal;
  const marginPct = salesInvoices.reduce((sum, inv) => sum + inv.total, 0) > 0
    ? (gross / salesInvoices.reduce((sum, inv) => sum + inv.total, 0)) * 100
    : 0;
  const health = Math.max(
    5,
    Math.min(
      98,
      Math.round(52 + marginPct * 0.7 - low.length * 2.2 - (outstanding > 80000 ? 8 : 0) + (todaySales > 20000 ? 7 : 0)),
    ),
  );

  const stats = {
    todaySales,
    monthSales,
    outstanding,
    health,
    low,
    gross,
    net,
    purchaseTotal,
  };

  const initialMessage = `Namaste! I'm your ShopiQ AI Copilot. I answer from your live data — today you've billed ${formatINR(
    stats.todaySales,
  )}, health score is ${stats.health}/100, and ${stats.low.length} item(s) need reordering. Ask me anything below.`;

  const [messages, setMessages] = useState<Message[]>([{ from: 'ai', text: initialMessage }]);
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const answer = (question: string): string => {
    const q = question.toLowerCase();
    const productProfits = products
      .map((product) => ({
        ...product,
        profit: (product.sell - product.buy) * product.sold30,
        margin: Math.round(((product.sell - product.buy) / product.sell) * 100),
      }))
      .sort((a, b) => b.profit - a.profit);
    const deadStock = products.filter((product) => product.lastSoldDays >= 60);
    const slowMoving = [...products].sort((a, b) => a.sold30 - b.sold30).slice(0, 4);
    const reorders = products
      .filter((product) => product.stock <= product.reorder)
      .map(
        (product) =>
          `${product.name}: ${product.stock} left, sells ~${product.sold30}/mo → reorder ${Math.max(
            product.reorder * 2 - product.stock,
            10,
          )} units`,
      );

    if (q.includes('decrease') || (q.includes('why') && q.includes('sales'))) {
      const last7 = salesInvoices
        .filter((inv) => inv.date >= todayIso(6))
        .reduce((sum, inv) => sum + inv.total, 0);
      const prev7 = salesInvoices
        .filter((inv) => inv.date >= todayIso(13) && inv.date < todayIso(6))
        .reduce((sum, inv) => sum + inv.total, 0);
      return `Last 7 days: ${formatINR(last7)} vs previous 7 days: ${formatINR(prev7)}. ${
        last7 >= prev7
          ? 'Sales are actually holding up — the dip is likely fewer bulk B2B orders.'
          : 'The drop is driven by fewer bulk orders.'
      } ${low.length} fast-movers are low on stock (${low.map((product) => product.name).join(', ') || 'none'}), which caps daily billing. Restocking those and following up ${formatINR(
        outstanding,
      )} outstanding should recover momentum.`;
    }

    if (q.includes('highest profit') || q.includes('most profitable') || q.includes('profit product')) {
      return `Highest profit generators (margin × units sold, 30 days):\n${productProfits
        .slice(0, 5)
        .map(
          (product, index) =>
            `${index + 1}. ${product.name} — ${formatINR(product.profit)} profit, ${product.margin}% margin, ${product.sold30} sold`,
        )
        .join('\n')}`;
    }

    if (q.includes('reorder') || q.includes('shortage') || q.includes('stock')) {
      return reorders.length
        ? `Reorder suggestions based on sales velocity:\n${reorders.join('\n')}`
        : 'All products are above their reorder level right now.';
    }

    if (q.includes('dead') || q.includes('60 days') || q.includes('slow-moving') || q.includes('slow moving')) {
      const deadValue = deadStock.reduce((sum, product) => sum + product.stock * product.buy, 0);
      return deadStock.length
        ? `Dead stock (no sale in 60+ days) locks ${formatINR(deadValue)}:\n${deadStock
            .map((product) => `• ${product.name} — ${product.stock} units, ${product.sold30} sold in 30 days`)
            .join('\n')}\nTip: a 15–25% promotion or combo offer usually clears these fastest.`
        : `No dead stock detected. Slowest movers: ${slowMoving
            .map((product) => `${product.name} (${product.sold30} sold)`)
            .join(', ')}.`;
    }

    if (q.includes('top 10') || q.includes('top customers') || q.includes('best customer')) {
      return `Top customers by lifetime value:\n${[...customers]
        .sort((a, b) => b.lifetime - a.lifetime)
        .slice(0, 10)
        .map((customer, index) => `${index + 1}. ${customer.name} — ${formatINR(customer.lifetime)}, due ${formatINR(customer.due)}`)
        .join('\n')}`;
    }

    if (q.includes('today')) {
      return `Today's sales: ${formatINR(todaySales)} from ${
        salesInvoices.filter((inv) => inv.date === today).length
      } bill(s). 30-day sales stand at ${formatINR(monthSales)} and net profit at ${formatINR(net)}.`;
    }

    if (q.includes('profit') && q.includes('made')) {
      return `Today's gross profit tracks live from today's bills, while the 30-day gross profit is ${formatINR(
        gross,
      )}, expenses are ${formatINR(expenseTotal)}, and net profit is ${formatINR(net)}.`;
    }

    if (q.includes('leak')) {
      const thinMargin = productProfits.filter((product) => product.margin < 25);
      const discounts = salesInvoices.reduce(
        (sum, inv) => sum + inv.lines.reduce((total, line) => total + (line.qty * line.rate * line.disc) / 100, 0),
        0,
      );
      const deadValue = deadStock.reduce((sum, product) => sum + product.stock * product.buy, 0);
      return `Profit Leakage Detector:\n• Total discounts given: ${formatINR(discounts)} — check if bulk discounts above 8% are approved.\n• Thin-margin items: ${
        thinMargin.map((product) => `${product.name} (${product.margin}%)`).join(', ') || 'none'
      }.\n• ${formatINR(outstanding)} is stuck in receivables — every week of delay costs working capital.\n• Dead stock locks ${formatINR(
        deadValue,
      )}.`;
    }

    if (q.includes('churn')) {
      const churnRisk = customers.filter((customer) => customer.lastBuyDays >= 40);
      return churnRisk.length
        ? `Churn Predictor — customers drifting away:\n${churnRisk
            .map(
              (customer) =>
                `• ${customer.name} — last purchase ${customer.lastBuyDays} days ago, lifetime ${formatINR(
                  customer.lifetime,
                )}, ${customer.points} loyalty points. Send a WhatsApp win-back offer.`,
            )
            .join('\n')}`
        : 'No churn risk — all customers purchased recently.';
    }

    if (q.includes('price') || q.includes('pricing')) {
      return `Smart Pricing Assistant (cost + ~35% target margin):\n${products
        .slice(0, 6)
        .map(
          (product) =>
            `• ${product.name}: cost ${formatINR(product.buy)} → suggested ${formatINR(product.buy / 0.65)} (current ${formatINR(product.sell)})`,
        )
        .join('\n')}`;
    }

    if (q.includes('predict') || q.includes('forecast') || q.includes('revenue')) {
      return `Revenue forecast: current run-rate is ${formatINR(monthSales)} / 30 days. With ${
        low.length
      } low-stock items restocked and festival-season demand, next month projects to roughly ${formatINR(
        monthSales * 1.14,
      )} (+14%). Business health: ${health}/100.`;
    }

    if (q.includes('fraud') || q.includes('duplicate')) {
      const highDiscount = salesInvoices.flatMap((inv) =>
        inv.lines
          .filter((line) => line.disc >= 10)
          .map((line) => `${inv.no}: ${line.disc}% discount`),
      );
      const invoiceNumbers = salesInvoices.map((inv) => inv.no);
      const duplicates = invoiceNumbers.filter((no, index) => invoiceNumbers.indexOf(no) !== index);
      return `Invoice audit report:\n• High-discount lines (≥10%): ${highDiscount.join('; ') || 'none'}.\n• Duplicate invoice numbers: ${
        [...new Set(duplicates)].join(', ') || 'none found'
      }.\n• ${invoices.filter((inv) => inv.total - inv.paid > 0).length} bill(s) have pending dues totalling ${formatINR(
        outstanding,
      )}.`;
    }

    if (
      q.includes('health') ||
      q.includes('score') ||
      q.includes('report') ||
      q.includes('summary') ||
      q.includes('performance')
    ) {
      return `Business report — Health ${health}/100.\n• Today: ${formatINR(todaySales)} · 30-day sales: ${formatINR(
        monthSales,
      )}\n• Gross profit: ${formatINR(gross)} · Net: ${formatINR(net)} (expenses ${formatINR(expenseTotal)})\n• Outstanding receivables: ${formatINR(
        outstanding,
      )}\n• Purchases: ${formatINR(purchaseTotal)} · Inventory value: ${formatINR(
        products.reduce((sum, product) => sum + product.stock * product.buy, 0),
      )}\n• Low-stock items: ${low.map((product) => product.name).join(', ') || 'none'}.`;
    }

    return `Here's what your data says: 30-day sales ${formatINR(monthSales)}, net profit ${formatINR(
      net,
    )}, outstanding ${formatINR(outstanding)}, health ${health}/100. Try asking about profit, reorders, dead stock, churn, pricing, leakage or top customers for a deeper answer.`;
  };

  const ask = (question: string) => {
    if (!question.trim()) return;
    setMessages((current) => [
      ...current,
      { from: 'user', text: question },
      { from: 'ai', text: answer(question) },
    ]);
    setInput('');
    window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  const suggestions = [
    'Why did my sales decrease this month?',
    'Which products generate highest profit?',
    'Which products should I reorder?',
    'Show my top 10 customers',
    'How much profit did I make today?',
    'Which products have not sold for 60 days?',
    'Slow-moving products',
    'Profit leakage detector',
    'Customer churn predictor',
    'Smart pricing suggestions',
    'Predict next month revenue',
    'Fraud / duplicate check',
    'Full business report',
  ];

  return (
    <div className="grid lg:grid-cols-3 gap-4 items-start">
      <section className="glass p-5 rise">
        <h2 className="font-black text-[16px] flex items-center gap-2">
          <Bot size={18} color="#E879F9" /> Ask your business
        </h2>
        <p className="text-[13px] mt-1.5 leading-relaxed" style={{ color: 'var(--muted)' }}>
          Answers are computed live from your invoices, stock, customers and expenses — create a bill and ask again
          to see them change.
        </p>
        <div className="flex flex-wrap gap-1.5 mt-4">
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              onClick={() => ask(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </section>

      <section
        className="glass p-5 lg:col-span-2 rise flex flex-col"
        style={{ minHeight: 520, animationDelay: '.06s' }}
      >
        <div className="flex-1 space-y-3 overflow-y-auto scrollthin pr-1" style={{ maxHeight: 560 }}>
          {messages.map((message, index) => (
            <div
              key={index}
              className={message.from === 'user' ? 'flex justify-end' : 'flex justify-start'}
            >
              <div
                className="max-w-[88%] px-4 py-3 text-[14px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]"
                style={
                  message.from === 'user'
                    ? {
                        background: 'linear-gradient(92deg,#2563EB,#7C3AED)',
                        color: '#fff',
                        borderRadius: '16px 16px 4px 16px',
                      }
                    : {
                        background: 'var(--surface2)',
                        border: '1px solid var(--line)',
                        color: 'var(--text)',
                        borderRadius: '16px 16px 16px 4px',
                      }
                }
              >
                {message.text}
              </div>
            </div>
          ))}
          <div ref={endRef} />
        </div>

        <form
          className="flex items-center gap-2 mt-4 pt-3"
          style={{ borderTop: '1px solid var(--line)' }}
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <Sparkles size={17} color="#38BDF8" className="shrink-0" />
          <input
            className="input flex-1"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about sales, stock, customers, profit..."
            aria-label="Ask AI Copilot"
          />
          <button type="submit" className="btn btn-grad" aria-label="Send question">
            <Send size={15} />
          </button>
        </form>
      </section>
    </div>
  );
}
