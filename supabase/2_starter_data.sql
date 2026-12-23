-- Starter settings, unit types and checklist. Run once, after 1_schema.sql.
-- Change the last block to your own name and Microsoft work email before running.
insert into public.settings(id) values (1);
insert into public.unit_types(name, sort) values
  ('Rooftop unit', 1),
  ('Indoor air handler', 2),
  ('Gas-fired heating or make-up air', 3),
  ('Cooling or heat recovery', 4);
insert into public.checklist_items(unit_type_id, group_name, label, sort) values
  (null, 'Labels', 'CSA label present and legible', 10),
  (null, 'Labels', 'Nameplate model, serial and voltage match the order', 20),
  (null, 'Labels', 'Warning and other stickers in place', 30),
  (null, 'Mechanical', 'Belts: tension and alignment (Not applicable if direct drive)', 40),
  (null, 'Mechanical', 'Drive: sheaves and set screws secure', 50),
  (null, 'Mechanical', 'Fan turns freely by hand', 60),
  (null, 'Mechanical', 'Shipping restraints fitted', 70),
  (null, 'Cabinet', 'Doors and latches secure', 80),
  (null, 'Cabinet', 'No dents, scratches or other damage', 90),
  (null, 'Cabinet', 'Interior clean, no loose tools or hardware', 100),
  (null, 'Electrical', 'Electrical panel closed', 110),
  (null, 'Electrical', 'Wiring secure', 120),
  (null, 'Electrical', 'Wiring diagram enclosed', 130),
  (null, 'Shipping', 'Ship-loose parts match the list, packed and tagged', 140),
  (null, 'Shipping', 'Manuals included', 150),
  (null, 'Shipping', 'Openings covered', 160),
  (null, 'Shipping', 'Lifting points and weight marked', 170),
  (null, 'Shipping', 'Unit wrapped or protected', 180),
  ((select id from public.unit_types where name = 'Rooftop unit'), 'Rooftop extras', 'Roof curb and hardware included, if ordered', 190),
  ((select id from public.unit_types where name = 'Rooftop unit'), 'Rooftop extras', 'Rain hoods included or fitted', 200),
  ((select id from public.unit_types where name = 'Rooftop unit'), 'Rooftop extras', 'Drain trap included, if ordered', 210),
  ((select id from public.unit_types where name = 'Indoor air handler'), 'Air handler extras', 'Section joining hardware and gaskets included', 220),
  ((select id from public.unit_types where name = 'Indoor air handler'), 'Air handler extras', 'Filters fitted or packed', 230),
  ((select id from public.unit_types where name = 'Gas-fired heating or make-up air'), 'Gas heat extras', 'Gas train secure and connections capped', 240),
  ((select id from public.unit_types where name = 'Gas-fired heating or make-up air'), 'Gas heat extras', 'Gas type on the label matches the order', 250),
  ((select id from public.unit_types where name = 'Cooling or heat recovery'), 'Cooling and recovery extras', 'Coils undamaged and connections capped', 260),
  ((select id from public.unit_types where name = 'Cooling or heat recovery'), 'Cooling and recovery extras', 'Refrigerant charge noted, if charged', 270),
  ((select id from public.unit_types where name = 'Cooling or heat recovery'), 'Cooling and recovery extras', 'Heat recovery wheel or core secure', 280);

-- The first administrator. You add everyone else inside the app.
insert into public.app_users(email, full_name, role) values ('YOUR.EMAIL@YOURCOMPANY.COM', 'YOUR NAME', 'admin');
