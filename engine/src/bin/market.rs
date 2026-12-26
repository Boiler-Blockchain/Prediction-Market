use boilermarket_engine::{Action, Command, Engine, EventKind, Outcome, TimeInForce};
use std::io::{self, BufRead, Write};

// Private line protocol. Only the local service writes this stream.
fn main() {
    let mut engine = Engine::new();
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        if line == "flush" {
            println!("done");
            io::stdout().flush().unwrap();
            continue;
        }
        let mut fields = line.split_whitespace().map(|n| n.parse::<u64>().unwrap());
        let mut next = || fields.next().unwrap();
        let seq = next();
        let market = next().into();
        let user = next().into();
        let command = match next() {
            0 => Command::RegisterMarket { market },
            1 => Command::PlaceOrder {
                market,
                user,
                outcome: if next() == 1 {
                    Outcome::Yes
                } else {
                    Outcome::No
                },
                action: if next() == 1 {
                    Action::Buy
                } else {
                    Action::Sell
                },
                price: next() as u8,
                qty: next(),
                tif: if next() == 1 {
                    TimeInForce::Ioc
                } else {
                    TimeInForce::Gtc
                },
            },
            2 => Command::CancelOrder {
                market,
                user,
                order: next().into(),
            },
            3 => Command::LockMarket { market },
            _ => panic!("invalid command"),
        };
        for event in engine.apply(seq.into(), command) {
            let n = event.event_no.get();
            match event.kind {
                EventKind::TradeExecuted {
                    maker,
                    taker,
                    price,
                    qty,
                    ..
                } => println!(
                    "{seq} {n} trade {} {} {} {}",
                    maker.get(),
                    taker.get(),
                    price.get(),
                    qty.get()
                ),
                EventKind::OrderCancelled { order, reason, .. } => {
                    println!("{seq} {n} cancel {} {reason:?}", order.get())
                }
                EventKind::OrderExpired { order, .. } => {
                    println!("{seq} {n} expire {}", order.get())
                }
                EventKind::OrderRejected { reason, .. } => println!("{seq} {n} reject {reason:?}"),
                _ => {}
            }
        }
    }
}
