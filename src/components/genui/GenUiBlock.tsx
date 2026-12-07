"use client";

import { Component, useMemo, type ComponentType, type ReactNode } from "react";
import { LazyMotion, MotionConfig, domMax } from "motion/react";
import { parseUiSpec, type UiSpec } from "@/lib/genui/schema";
import { Icon } from "@/components/ui/icons";
import BinarySearch from "./BinarySearch";
import Steps from "./Steps";
import Quiz from "./Quiz";
import Compare from "./Compare";
import Plot from "./Plot";
import Chart from "./Chart";
import Timeline from "./Timeline";
import Flow from "./Flow";
import { Accordion, Tabs } from "./Tabs";
import CodeTrace from "./CodeTrace";
import "./genui.css";

// Registry: spec type -> component. The model chooses the type; these decide the look and behaviour.
const REGISTRY: { [K in UiSpec["type"]]?: ComponentType<{ spec: Extract<UiSpec, { type: K }> }> } = {
  "binary-search": BinarySearch,
  steps: Steps,
  quiz: Quiz,
  compare: Compare,
  plot: Plot,
  chart: Chart,
  timeline: Timeline,
  flow: Flow,
  tabs: Tabs,
  accordion: Accordion,
  "code-trace": CodeTrace
};

function Problem({ message, source }: { message: string; source: string }) {
  return (
    <div className="g-problem" role="note">
      <Icon name="alert" size={16} />
      <div>
        <p>This visual couldn’t be shown. {message}</p>
        <details>
          <summary>Show the description</summary>
          <pre>{source}</pre>
        </details>
      </div>
    </div>
  );
}

class Boundary extends Component<{ source: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Problem message="Something went wrong while drawing it." source={this.props.source} /> : this.props.children;
  }
}

/** Renders one ```ui block. Validated against the schema first; nothing from the model is executed. */
export default function GenUiBlock({ source }: { source: string }) {
  const parsed = useMemo(() => parseUiSpec(source), [source]);
  if (!parsed.ok) return <Problem message={parsed.error} source={source} />;
  const View = REGISTRY[parsed.spec.type] as ComponentType<{ spec: UiSpec }> | undefined;
  if (!View) return <Problem message={`“${parsed.spec.type}” visuals aren’t available yet.`} source={source} />;
  return (
    <Boundary source={source}>
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion="user">
          <View spec={parsed.spec} />
        </MotionConfig>
      </LazyMotion>
    </Boundary>
  );
}
