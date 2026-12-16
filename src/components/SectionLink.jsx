function focusSection(event) {
  const target = document.getElementById(event.currentTarget.hash.slice(1))
  if (!target) return
  event.preventDefault()
  target.focus({ preventScroll: true })
  target.scrollIntoView()
}

export default function SectionLink({ to, children, className }) {
  return (
    <a href={'#' + to} className={className} onClick={import.meta.env.SIP_EMBED ? focusSection : undefined}>
      {children}
    </a>
  )
}
