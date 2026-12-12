// Quiet Time for the Mac: the same app as the website, in its own window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    quiet_time_lib::run()
}
