import { Component, createRef } from "inferno";

interface LabelComponentProps {
    onUpdate: (el: any) => void;
    onMount: (el: any) => void;
    onUnmount: (el: any) => void;
}

export default class LabelComponent extends Component<LabelComponentProps> {
    declare element: any;

    constructor(props: LabelComponentProps) {
        super(props);
        this.element = createRef();
    }

    componentDidUpdate() {
        this.props.onUpdate(this.element.current);
    }

    componentDidMount() {
        this.props.onMount(this.element.current);
    }

    componentWillUnmount() {
        this.props.onUnmount(this.element.current);
    }
}
