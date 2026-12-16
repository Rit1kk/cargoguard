import { useEffect, useMemo, useRef } from 'react'
import { init, use as registerECharts } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { DataZoomInsideComponent, DataZoomSliderComponent, GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { formatReading, formatTime, observedAt, STALE_MS } from '../telemetry/model.js'

registerECharts([LineChart, GridComponent, TooltipComponent, DataZoomInsideComponent, DataZoomSliderComponent, CanvasRenderer])

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
})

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
    instance.setOption({
      animation: false, textStyle: { color: '#a6afae' },
      grid: { top: 32, right: 20, bottom: 65, left: 58 },
      tooltip: {
        trigger: 'axis', renderMode: 'richText',
        formatter: ([point]) => point?.data?.packet
          ? formatTime(point.value[0]) + '\n' + name + '  ' + formatReading(point.value[1], unit, 2) : '',
      },
      xAxis: { type: 'time', axisLabel: { formatter: (value) => clock.format(value) } },
      yAxis: { type: 'value', name: unit, scale: true, splitLine: { lineStyle: { color: '#31373a' } } },
      dataZoom: [{ type: 'slider', height: 20, bottom: 12, showDetail: false, showDataShadow: false,
        filterMode: 'none', borderColor: '#31373a', fillerColor: 'rgba(228,178,104,0.18)' },
      { type: 'inside', filterMode: 'none', zoomOnMouseWheel: 'ctrl' }],
      series: [{ type: 'line', data, connectNulls: false, showSymbol: data.length <= 100,
        itemStyle: { color: '#e4b268' }, lineStyle: { width: 1.5 }, symbolSize: 7 }],
    }, { notMerge: reset })
    function inspect(event) {
      if (event.data?.packet) onInspect(event.data.packet)
    }
    instance.on('click', 'series', inspect)
    return () => instance.off('click', inspect)
  }, [data, selectionKey, name, unit, onInspect])

  return <div ref={mount} className="history-chart" role="img" aria-label={name + ' history chart. Times are in IST.'} />
}
