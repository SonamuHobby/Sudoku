// Release에서는 뒤에 콘솔 창이 뜨지 않게 한다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    sonamu_sudoku_lib::run()
}
