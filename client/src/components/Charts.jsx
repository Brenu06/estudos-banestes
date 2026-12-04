/**
 * Gráficos (Chart.js). Cores lidas das variáveis CSS do tema, para que o modo
 * escuro use os tons próprios (validados) em vez de uma inversão automática.
 */
import {
  Chart as ChartJS, CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { useTheme } from '../theme.jsx';

ChartJS.register(CategoryScale, LinearScale, BarElement, LineElement, PointElement, ArcElement, Tooltip, Legend, Filler);

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function baseOptions({ yMax, ySuffix = '', legend = false, horizontal = false, stacked = false }) {
  const grid = css('--grid');
  const ink2 = css('--text-2');
  const axis = css('--axis');
  const valueAxis = {
    beginAtZero: true,
    max: yMax,
    stacked,
    grid: { color: grid, drawTicks: false },
    border: { display: false },
    ticks: { color: ink2, padding: 6, precision: ySuffix === 'h' ? 1 : 0, callback: (v) => `${v}${ySuffix}` },
  };
  const catAxis = { stacked, grid: { display: false }, border: { color: axis }, ticks: { color: ink2, autoSkipPadding: 8, maxRotation: 0 } };
  return {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: horizontal ? 'y' : 'x',
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: legend, position: 'top', align: 'start', labels: { color: ink2, boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 3 } },
      tooltip: {
        backgroundColor: css('--surface'), titleColor: css('--text'), bodyColor: css('--text'), borderColor: css('--border'), borderWidth: 1, padding: 10,
        callbacks: { label: (c) => ` ${c.dataset.label}: ${c.formattedValue}${ySuffix}` },
      },
    },
    scales: horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis },
  };
}

const barStyle = (color) => ({ backgroundColor: color, borderRadius: 4, borderSkipped: 'start', maxBarThickness: 24, borderColor: css('--surface'), borderWidth: 0 });

/** Linha: evolução de um valor no tempo (uma série). */
export function LineChart({ labels, values, label, ySuffix = '', yMax, height = 260 }) {
  const { theme } = useTheme();
  const color = css('--series-1');
  const data = {
    labels,
    datasets: [{ label, data: values, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: css('--surface'), pointBorderWidth: 2, tension: 0.25, spanGaps: true }],
  };
  return <div className="chart-box" style={{ height }}><Line key={theme} data={data} options={baseOptions({ yMax, ySuffix })} aria-label={label} role="img" /></div>;
}

/** Barras: uma ou mais séries (categóricas na ordem fixa da paleta). */
export function BarChart({ labels, series, ySuffix = '', yMax, horizontal, stacked, height = 260 }) {
  const { theme } = useTheme();
  const colors = [css('--series-1'), css('--series-2'), css('--series-3')];
  const data = {
    labels,
    datasets: series.map((s, i) => ({ label: s.label, data: s.values, ...barStyle(s.color ? css(s.color) : colors[i]), ...(stacked ? { borderWidth: { top: 0, right: 2, bottom: 0, left: 0 }, borderSkipped: false, borderRadius: 0 } : {}) })),
  };
  return (
    <div className="chart-box" style={{ height }}>
      <Bar key={theme} data={data} options={baseOptions({ yMax, ySuffix, legend: series.length > 1, horizontal, stacked })} role="img" aria-label={series.map((s) => s.label).join(', ')} />
    </div>
  );
}
