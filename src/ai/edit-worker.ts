import { executeEdit } from "./execute-edit";

self.onmessage = ({ data }) => executeEdit(data, (message) => self.postMessage(message));
