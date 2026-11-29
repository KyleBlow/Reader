import { Component, OnInit, signal } from "@angular/core";
import { invoke } from "@tauri-apps/api/core";

@Component({
  selector: "app-root",
  templateUrl: "./app.component.html",
  styleUrl: "./app.component.css",
})
export class AppComponent implements OnInit {
  coreStatus = signal("Connecting to app core…");

  ngOnInit(): void {
    // Round-trip to Rust to confirm the UI ↔ core bridge works.
    invoke<string>("app_version")
      .then((version) => this.coreStatus.set(`Core connected · v${version}`))
      .catch(() => this.coreStatus.set("Core not reachable (running outside Tauri?)"));
  }
}
