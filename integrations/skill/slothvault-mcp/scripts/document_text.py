"""Project Document v1 into prose for offline editorial checks. The MCP validator is authoritative."""
import re


def document_text(doc: dict) -> str:
    if not isinstance(doc, dict) or doc.get('type') != 'doc' or doc.get('version') != 1 or not isinstance(doc.get('content'), list):
        raise ValueError('Expected Document v1 object')

    def render(node, depth=1):
        if depth > 40 or not isinstance(node, dict):
            raise ValueError('Invalid document node')
        kind, attrs = node.get('type'), node.get('attrs', {})
        if not isinstance(attrs, dict):
            raise ValueError('Invalid node attributes')
        if kind in ('echarts', 'counter', 'mermaid'):
            return ''  # Examples and option strings are not article facts or links.
        if kind == 'markdownFragment':
            return str(attrs.get('source', ''))
        children = [render(item, depth + 1) for item in node.get('content', [])]
        text = ''.join(children)
        if kind == 'text':
            text = node['text']
        elif kind == 'heading':
            text = '#' * int(attrs['level']) + ' ' + text
        elif kind == 'hardBreak':
            return '\n'
        elif kind == 'image':
            text = f"![{attrs.get('alt', '')}]({attrs['src']})"
        elif kind == 'attachment':
            text = f"[{attrs['label']}]({attrs['href']})"
        elif kind == 'codeBlock':
            size = max((len(part) for part in re.findall(r'`+', text)), default=0)
            fence = '`' * max(3, size + 1)
            return f"{fence}{attrs.get('language', '')}\n{text}\n{fence}"
        elif kind not in ('paragraph', 'tableCell'):
            text = '\n\n'.join(children)
        for mark in node.get('marks', []):
            if mark['type'] == 'link':
                text = f"[{text}]({mark['attrs']['href']})"
            elif mark['type'] == 'code':
                text = '`' + text + '`'
        return text

    return '\n\n'.join(render(n) for n in doc['content'])
