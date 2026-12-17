import { useEffect, useMemo, useRef } from 'react'
import { init, use as registerECharts } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomSliderComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { formatReading, formatTime, observedAt, STALE_MS } from '../telemetry/model.js'

registerECharts([LineChart, GridComponent, TooltipComponent, DataZoomSliderComponent, CanvasRenderer])

const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function valueBound({ min, max }, field, edge) {
  const step = field === 'acceleration' ? 0.1 : 1
  const padding = Math.max(step, (max - min) * 0.08)
  if (edge === 'min') {
    const bound = Math.floor((min - padding) / step) * step
    return ['humidity', 'acceleration', 'tilt'].includes(field) && min >= 0 ? Math.max(0, bound) : bound
  }
  const bound = Math.ceil((max + padding) / step) * step
  return field === 'humidity' && max <= 100 ? Math.min(100, bound) : bound
}

export default function HistoryChart({ packets, metric, selectionKey, onInspect }) {
  const mount = useRef(null)
  const chart = useRef(null)
  const zoomKey = useRef(null)
  const [field, name, unit] = metric
  const data = useMemo(() => {
    const result = []
    const sorted = [...packets].sort((a, b) => observedAt(a) - observedAt(b))
    let previous
    for (const packet of sorted) {
      const time = observedAt(packet)
      if (previous && (time - observedAt(previous) > STALE_MS || packet.bootId !== previous.bootId)) {
        result.push({ value: [(time + observedAt(previous)) / 2, null] })
      }
      result.push({ value: [time, packet[field]], packet })
      previous = packet
    }
    return result
  }, [packets, field])

  useEffect(() => {
    const instance = init(mount.current, null, { devicePixelRatio: Math.min(1.25, window.devicePixelRatio || 1) })
    chart.current = instance
    const observer = new ResizeObserver(() => instance.resize())
    observer.observe(mount.current)
    return () => { observer.disconnect(); instance.dispose() }
  }, [])

  useEffect(() => {
    const instance = chart.current
    const reset = zoomKey.current !== selectionKey
    zoomKey.current = selectionKey
    const crossesMidnight = day.format(data[0].value[0]) !== day.format(data.at(-1).value[0])
    const zoom = data.length > 3
    instance.setOption({
      animation: false, useUTC: true, textStyle: { color: '#b2b6b9', fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { top: 32, right: 19, bottom: zoom ? 62 : 39, left: 48, outerBoundsMode: 'same' },
      tooltip: {
        trigger: 'axis', renderMode: 'richText', confine: true,
        backgroundColor: '#252729', borderColor: '#54585a', textStyle: { color: '#ebedef', fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: '#77736b' } },
        formatter: ([point]) => point?.data?.packet
          ? formatTime(point.value[0]) + '\n' + name + '  ' + formatReading(point.value[1], unit, field === 'acceleration' ? 2 : 1) : '',
      },
      xAxis: {
        type: 'time', splitNumber: 4, minInterval: 1000, axisLine: { lineStyle: { color: '#56595c' } },
        axisLabel: { color: '#bfc3c6', hideOverlap: true, showMinLabel: false, showMaxLabel: false,
          formatter: (value) => crossesMidnight ? day.format(value) + '\n' + clock.format(value) : clock.format(value) },
      },
      yAxis: { type: 'value', name: unit, nameGap: 12, scale: true, splitNumber: 4,
        min: (extent) => valueBound(extent, field, 'min'),
        max: (extent) => valueBound(extent, field, 'max'),
        minInterval: field === 'acceleration' ? 0.05 : 1,
        axisLabel: { color: '#bfc3c6' }, splitLine: { lineStyle: { color: '#35383a' } } },
      dataZoom: [{ type: 'slider', show: zoom, height: 14, bottom: 10, showDetail: false, showDataShadow: false,
        moveHandleSize: 0, brushSelect: false, emphasis: { fillerColor: 'rgba(228,181,122,0.24)' },
        filterMode: 'filter', borderColor: '#4d5052', backgroundColor: '#242629',
        handleSize: '90%', handleStyle: { color: '#cfaa79', borderColor: '#cfaa79' }, fillerColor: 'rgba(228,181,122,0.15)' }],
      series: [{ type: 'line', data, connectNulls: false, showSymbol: true,
        itemStyle: { color: '#e4b57a' }, lineStyle: { width: 2 }, symbolSize: data.length > 100 ? 2 : 4 }],
    }, { notMerge: reset })
    function inspect(event) {
      if (event.data?.packet) onInspect(event.data.packet)
    }
    instance.on('click', 'series', inspect)
    return () => instance.off('click', inspect)
  }, [data, selectionKey, field, name, unit, onInspect])

  return <div ref={mount} className="history-chart" role="img" aria-label={name + ' history chart. Times are in IST.'} />
}
