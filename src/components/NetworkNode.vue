<script setup lang="ts">
import { Handle, Position, type NodeProps } from '@vue-flow/core'
import type { NetworkNodeData } from '../domain/model'

defineProps<NodeProps<NetworkNodeData>>()
</script>

<template>
  <div class="network-node" :class="[data.kind, { selected }]">
    <Handle id="target-top" class="target-port top-port" type="target" :position="Position.Top" />
    <Handle id="source-top" class="source-port top-port" type="source" :position="Position.Top" />
    <Handle id="target-right" class="target-port right-port" type="target" :position="Position.Right" />
    <Handle id="source-right" class="source-port right-port" type="source" :position="Position.Right" />
    <Handle id="target-bottom" class="target-port bottom-port" type="target" :position="Position.Bottom" />
    <Handle id="source-bottom" class="source-port bottom-port" type="source" :position="Position.Bottom" />
    <Handle id="target-left" class="target-port left-port" type="target" :position="Position.Left" />
    <Handle id="source-left" class="source-port left-port" type="source" :position="Position.Left" />
    <span class="node-kind">{{ data.kind === 'switch' ? '交换机' : '终端' }}</span>
    <strong>{{ data.label }}</strong>
  </div>
</template>

<style scoped>
.network-node {
  width: 148px;
  min-height: 72px;
  border: 1px solid #9bb1bf;
  border-radius: 8px;
  background: #f7fafb;
  box-shadow: 0 12px 24px rgba(20, 34, 44, 0.08);
  color: #17313f;
  display: grid;
  align-content: center;
  gap: 4px;
  padding: 12px 16px;
  box-sizing: border-box;
  text-align: left;
}

.network-node.switch {
  border-color: #6d8ba1;
  background: #eaf2f6;
}

.network-node.end-system {
  border-color: #7ca489;
  background: #eff8f1;
}

.network-node.selected {
  border-color: #1a7b8c;
  box-shadow: 0 0 0 3px rgba(26, 123, 140, 0.18), 0 14px 30px rgba(20, 34, 44, 0.14);
}

.node-kind {
  color: #4f6774;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0;
  line-height: 1;
  text-transform: uppercase;
}

strong {
  overflow-wrap: anywhere;
  font-size: 15px;
  letter-spacing: 0;
  line-height: 1.2;
}

:deep(.vue-flow__handle) {
  border: 1px solid #f8fafb;
  height: 9px;
  width: 9px;
}

:deep(.source-port) {
  background: #1a7b8c;
}

:deep(.target-port) {
  background: #1a7b8c;
}
</style>
