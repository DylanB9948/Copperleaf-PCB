<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE eagle SYSTEM "eagle.dtd">
<!-- hand-made fixture for Copperleaf PCB tests -->
<eagle version="7.7.0">
<drawing>
<settings><setting alwaysvectorfont="no"/></settings>
<grid distance="0.1" unitdist="inch" unit="inch" style="lines" multiple="1" display="no" altdistance="0.01" altunitdist="inch" altunit="inch"/>
<layers>
<layer number="1" name="Top" color="4" fill="1" visible="yes" active="yes"/>
<layer number="21" name="tPlace" color="7" fill="1" visible="yes" active="yes"/>
<layer number="91" name="Nets" color="2" fill="1" visible="yes" active="yes"/>
<layer number="94" name="Symbols" color="4" fill="1" visible="yes" active="yes"/>
</layers>
<schematic xreflabel="%F%N/%S.%C%R" xrefpart="/%S.%C%R">
<libraries>
<library name="mini">
<description>Hand-made test library</description>
<packages>
<package name="R0805">
<description>Chip resistor 0805</description>
<smd name="1" x="-0.95" y="0" dx="1.3" dy="1.5" layer="1"/>
<smd name="2" x="0.95" y="0" dx="1.3" dy="1.5" layer="1" roundness="25"/>
<wire x1="-0.4" y1="0.7" x2="0.4" y2="0.7" width="0.127" layer="21"/>
<wire x1="-0.4" y1="-0.7" x2="0.4" y2="-0.7" width="0.127" layer="21"/>
<text x="-1" y="1.2" size="1" layer="25">&gt;NAME</text>
<text x="-1" y="-2.2" size="1" layer="27">&gt;VALUE</text>
</package>
<package name="DIL8">
<pad name="1" x="-3.81" y="-3.81" drill="0.8" shape="square" rot="R90"/>
<pad name="2" x="-1.27" y="-3.81" drill="0.8" shape="long" rot="R90"/>
<pad name="3" x="1.27" y="-3.81" drill="0.8" shape="long" rot="R90"/>
<pad name="4" x="3.81" y="-3.81" drill="0.8" shape="long" rot="R90"/>
<pad name="5" x="3.81" y="3.81" drill="0.8" diameter="1.6" shape="octagon"/>
<pad name="6" x="1.27" y="3.81" drill="0.8" diameter="1.6"/>
<pad name="7" x="-1.27" y="3.81" drill="0.8" diameter="1.6"/>
<pad name="8" x="-3.81" y="3.81" drill="0.8" diameter="1.6"/>
<wire x1="-5.08" y1="-2.54" x2="5.08" y2="-2.54" width="0.1524" layer="21"/>
<wire x1="-5.08" y1="2.54" x2="-5.08" y2="0.635" width="0.1524" layer="21"/>
<wire x1="-5.08" y1="-0.635" x2="-5.08" y2="0.635" width="0.1524" layer="21" curve="180"/>
<rectangle x1="4" y1="-1" x2="5" y2="1" layer="21"/>
<hole x="0" y="0" drill="1.2"/>
</package>
<package name="TO92">
<pad name="1" x="-2.54" y="0" drill="0.8" shape="octagon"/>
<pad name="2" x="0" y="0" drill="0.8" shape="octagon"/>
<pad name="3" x="2.54" y="0" drill="0.8" shape="octagon"/>
<wire x1="-2.095" y1="-1.651" x2="2.095" y2="-1.651" width="0.127" layer="21"/>
<wire x1="2.095" y1="-1.651" x2="-2.095" y2="-1.651" width="0.127" layer="21" curve="-260"/>
<circle x="0" y="1" radius="0.3" width="0" layer="21"/>
</package>
<package name="LOGO">
<wire x1="0" y1="0" x2="1" y2="1" width="0.2" layer="21"/>
</package>
</packages>
<symbols>
<symbol name="R">
<wire x1="-2.54" y1="-0.889" x2="2.54" y2="-0.889" width="0.254" layer="94"/>
<wire x1="2.54" y1="0.889" x2="-2.54" y2="0.889" width="0.254" layer="94"/>
<wire x1="2.54" y1="-0.889" x2="2.54" y2="0.889" width="0.254" layer="94"/>
<wire x1="-2.54" y1="-0.889" x2="-2.54" y2="0.889" width="0.254" layer="94"/>
<text x="-3.81" y="1.4" size="1.778" layer="95">&gt;NAME</text>
<text x="-3.81" y="-3.2" size="1.778" layer="96">&gt;VALUE</text>
<pin name="1" x="-5.08" y="0" visible="off" length="short" direction="pas" swaplevel="1"/>
<pin name="2" x="5.08" y="0" visible="off" length="short" direction="pas" swaplevel="1" rot="R180"/>
</symbol>
<symbol name="NPN">
<wire x1="0" y1="2.54" x2="0" y2="-2.54" width="0.254" layer="94"/>
<wire x1="0" y1="0.8" x2="2.54" y2="2.54" width="0.1524" layer="94"/>
<wire x1="0" y1="-0.8" x2="2.54" y2="-5.08" width="0.1524" layer="94"/>
<circle x="1" y="0" radius="3.5" width="0.254" layer="94"/>
<polygon width="0.1" layer="94"><vertex x="2" y="-4"/><vertex x="1.5" y="-3"/><vertex x="2.4" y="-3.2"/></polygon>
<text x="5" y="0" size="1.778" layer="95">&gt;NAME</text>
<text x="5" y="-2.54" size="1.778" layer="96">&gt;VALUE</text>
<pin name="B" x="-2.54" y="0" visible="off" length="short" direction="in"/>
<pin name="C" x="2.54" y="5.08" visible="off" length="short" direction="pas" rot="R270"/>
<pin name="E" x="2.54" y="-7.62" visible="off" length="short" direction="pas" rot="R90"/>
</symbol>
<symbol name="OPAMP">
<wire x1="-5.08" y1="5.08" x2="5.08" y2="0" width="0.4064" layer="94"/>
<wire x1="5.08" y1="0" x2="-5.08" y2="-5.08" width="0.4064" layer="94"/>
<wire x1="-5.08" y1="-5.08" x2="-5.08" y2="5.08" width="0.4064" layer="94"/>
<text x="-3" y="2" size="1.27" layer="94">+</text>
<pin name="+IN" x="-7.62" y="2.54" visible="pad" length="short" direction="in"/>
<pin name="-IN" x="-7.62" y="-2.54" visible="pad" length="short" direction="in"/>
<pin name="OUT" x="7.62" y="0" visible="pad" length="short" direction="out" rot="R180"/>
</symbol>
<symbol name="PWRN">
<text x="1.27" y="0" size="1.778" layer="95">&gt;NAME</text>
<pin name="V+" x="0" y="7.62" visible="pad" length="middle" direction="pwr" rot="R270"/>
<pin name="V-" x="0" y="-7.62" visible="pad" length="middle" direction="pwr" rot="R90"/>
</symbol>
<symbol name="GND">
<wire x1="-1.905" y1="0" x2="1.905" y2="0" width="0.254" layer="94"/>
<text x="-2.54" y="-2.54" size="1.778" layer="96">&gt;VALUE</text>
<pin name="GND" x="0" y="2.54" visible="off" length="short" direction="sup" rot="R270"/>
</symbol>
<symbol name="FRAME">
<wire x1="0" y1="0" x2="100" y2="0" width="0.1" layer="94"/>
</symbol>
</symbols>
<devicesets>
<deviceset name="R-" prefix="R" uservalue="yes">
<description>Resistor</description>
<gates><gate name="G$1" symbol="R" x="0" y="0"/></gates>
<devices><device name="0805" package="R0805">
<connects><connect gate="G$1" pin="1" pad="1"/><connect gate="G$1" pin="2" pad="2"/></connects>
<technologies><technology name=""/></technologies>
</device></devices>
</deviceset>
<deviceset name="NPN" prefix="Q" uservalue="yes">
<gates><gate name="G$1" symbol="NPN" x="0" y="0"/></gates>
<devices><device name="" package="TO92">
<connects><connect gate="G$1" pin="B" pad="2"/><connect gate="G$1" pin="C" pad="3"/><connect gate="G$1" pin="E" pad="1"/></connects>
<technologies><technology name=""/></technologies>
</device></devices>
</deviceset>
<deviceset name="LM358" prefix="IC">
<description>&lt;b&gt;Dual&lt;/b&gt; op-amp</description>
<gates>
<gate name="A" symbol="OPAMP" x="0" y="0" swaplevel="1"/>
<gate name="B" symbol="OPAMP" x="0" y="20" swaplevel="1"/>
<gate name="P" symbol="PWRN" x="20" y="0" addlevel="request"/>
</gates>
<devices><device name="N" package="DIL8">
<connects>
<connect gate="A" pin="+IN" pad="3"/><connect gate="A" pin="-IN" pad="2"/><connect gate="A" pin="OUT" pad="1"/>
<connect gate="B" pin="+IN" pad="5"/><connect gate="B" pin="-IN" pad="6"/><connect gate="B" pin="OUT" pad="7"/>
<connect gate="P" pin="V+" pad="8"/><connect gate="P" pin="V-" pad="4"/>
</connects>
<technologies><technology name=""/></technologies>
</device></devices>
</deviceset>
<deviceset name="GND" prefix="SUPPLY">
<gates><gate name="1" symbol="GND" x="0" y="0"/></gates>
<devices><device name=""><technologies><technology name=""/></technologies></device></devices>
</deviceset>
<deviceset name="FRAME">
<gates><gate name="G$1" symbol="FRAME" x="0" y="0"/></gates>
<devices><device name=""><technologies><technology name=""/></technologies></device></devices>
</deviceset>
</devicesets>
</library>
</libraries>
<attributes/>
<variantdefs/>
<classes><class number="0" name="default" width="0" drill="0"/></classes>
<parts>
<part name="Q1" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q2" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q3" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q4" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q5" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q6" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q7" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="Q8" library="mini" deviceset="NPN" device="" value="BC547"/>
<part name="IC1" library="mini" deviceset="LM358" device="N" value="LM358N"/>
<part name="R1" library="mini" deviceset="R-" device="0805" value="10k"/>
<part name="SUPPLY1" library="mini" deviceset="GND" device=""/>
<part name="FRAME1" library="mini" deviceset="FRAME" device=""/>
</parts>
<sheets>
<sheet>
<plain>
<text x="10" y="150" size="2.54" layer="91">Orientation &amp; wiring fixture</text>
</plain>
<instances>
<instance part="Q1" gate="G$1" x="20.32" y="20.32"/>
<instance part="Q2" gate="G$1" x="50.8" y="20.32" rot="R90"/>
<instance part="Q3" gate="G$1" x="81.28" y="20.32" rot="R180"/>
<instance part="Q4" gate="G$1" x="111.76" y="20.32" rot="R270"/>
<instance part="Q5" gate="G$1" x="20.32" y="50.8" rot="MR0"/>
<instance part="Q6" gate="G$1" x="50.8" y="50.8" rot="MR90"/>
<instance part="Q7" gate="G$1" x="81.28" y="50.8" rot="MR180"/>
<instance part="Q8" gate="G$1" x="111.76" y="50.8" rot="MR270"/>
<instance part="FRAME1" gate="G$1" x="0" y="0"/>
<instance part="IC1" gate="A" x="30.48" y="101.6"/>
<instance part="IC1" gate="B" x="81.28" y="101.6" rot="MR90"/>
<instance part="R1" gate="G$1" x="55.88" y="127" rot="MR270"/>
<instance part="SUPPLY1" gate="1" x="55.88" y="76.2"/>
</instances>
<busses/>
<nets>
<net name="Q1_B" class="0">
<segment>
<pinref part="Q1" gate="G$1" pin="B"/>
<wire x1="17.78" y1="20.32" x2="12.7" y2="20.32" width="0.1524" layer="91"/>
<label x="13.2" y="20.82" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q1_C" class="0">
<segment>
<pinref part="Q1" gate="G$1" pin="C"/>
<wire x1="22.86" y1="25.4" x2="22.86" y2="30.48" width="0.1524" layer="91"/>
<label x="23.36" y="30.98" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q1_E" class="0">
<segment>
<pinref part="Q1" gate="G$1" pin="E"/>
<wire x1="22.86" y1="12.7" x2="22.86" y2="7.62" width="0.1524" layer="91"/>
<label x="23.36" y="8.12" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q2_B" class="0">
<segment>
<pinref part="Q2" gate="G$1" pin="B"/>
<wire x1="50.8" y1="17.78" x2="50.8" y2="12.7" width="0.1524" layer="91"/>
<label x="51.3" y="13.2" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q2_C" class="0">
<segment>
<pinref part="Q2" gate="G$1" pin="C"/>
<wire x1="45.72" y1="22.86" x2="40.64" y2="22.86" width="0.1524" layer="91"/>
<label x="41.14" y="23.36" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q2_E" class="0">
<segment>
<pinref part="Q2" gate="G$1" pin="E"/>
<wire x1="58.42" y1="22.86" x2="63.5" y2="22.86" width="0.1524" layer="91"/>
<label x="64" y="23.36" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q3_B" class="0">
<segment>
<pinref part="Q3" gate="G$1" pin="B"/>
<wire x1="83.82" y1="20.32" x2="88.9" y2="20.32" width="0.1524" layer="91"/>
<label x="89.4" y="20.82" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q3_C" class="0">
<segment>
<pinref part="Q3" gate="G$1" pin="C"/>
<wire x1="78.74" y1="15.24" x2="78.74" y2="10.16" width="0.1524" layer="91"/>
<label x="79.24" y="10.66" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q3_E" class="0">
<segment>
<pinref part="Q3" gate="G$1" pin="E"/>
<wire x1="78.74" y1="27.94" x2="78.74" y2="33.02" width="0.1524" layer="91"/>
<label x="79.24" y="33.52" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q4_B" class="0">
<segment>
<pinref part="Q4" gate="G$1" pin="B"/>
<wire x1="111.76" y1="22.86" x2="111.76" y2="27.94" width="0.1524" layer="91"/>
<label x="112.26" y="28.44" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q4_C" class="0">
<segment>
<pinref part="Q4" gate="G$1" pin="C"/>
<wire x1="116.84" y1="17.78" x2="121.92" y2="17.78" width="0.1524" layer="91"/>
<label x="122.42" y="18.28" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q4_E" class="0">
<segment>
<pinref part="Q4" gate="G$1" pin="E"/>
<wire x1="104.14" y1="17.78" x2="99.06" y2="17.78" width="0.1524" layer="91"/>
<label x="99.56" y="18.28" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q5_B" class="0">
<segment>
<pinref part="Q5" gate="G$1" pin="B"/>
<wire x1="22.86" y1="50.8" x2="27.94" y2="50.8" width="0.1524" layer="91"/>
<label x="28.44" y="51.3" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q5_C" class="0">
<segment>
<pinref part="Q5" gate="G$1" pin="C"/>
<wire x1="17.78" y1="55.88" x2="17.78" y2="60.96" width="0.1524" layer="91"/>
<label x="18.28" y="61.46" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q5_E" class="0">
<segment>
<pinref part="Q5" gate="G$1" pin="E"/>
<wire x1="17.78" y1="43.18" x2="17.78" y2="38.1" width="0.1524" layer="91"/>
<label x="18.28" y="38.6" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q6_B" class="0">
<segment>
<pinref part="Q6" gate="G$1" pin="B"/>
<wire x1="50.8" y1="48.26" x2="50.8" y2="43.18" width="0.1524" layer="91"/>
<label x="51.3" y="43.68" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q6_C" class="0">
<segment>
<pinref part="Q6" gate="G$1" pin="C"/>
<wire x1="55.88" y1="53.34" x2="60.96" y2="53.34" width="0.1524" layer="91"/>
<label x="61.46" y="53.84" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q6_E" class="0">
<segment>
<pinref part="Q6" gate="G$1" pin="E"/>
<wire x1="43.18" y1="53.34" x2="38.1" y2="53.34" width="0.1524" layer="91"/>
<label x="38.6" y="53.84" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q7_B" class="0">
<segment>
<pinref part="Q7" gate="G$1" pin="B"/>
<wire x1="78.74" y1="50.8" x2="73.66" y2="50.8" width="0.1524" layer="91"/>
<label x="74.16" y="51.3" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q7_C" class="0">
<segment>
<pinref part="Q7" gate="G$1" pin="C"/>
<wire x1="83.82" y1="45.72" x2="83.82" y2="40.64" width="0.1524" layer="91"/>
<label x="84.32" y="41.14" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q7_E" class="0">
<segment>
<pinref part="Q7" gate="G$1" pin="E"/>
<wire x1="83.82" y1="58.42" x2="83.82" y2="63.5" width="0.1524" layer="91"/>
<label x="84.32" y="64" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q8_B" class="0">
<segment>
<pinref part="Q8" gate="G$1" pin="B"/>
<wire x1="111.76" y1="53.34" x2="111.76" y2="58.42" width="0.1524" layer="91"/>
<label x="112.26" y="58.92" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q8_C" class="0">
<segment>
<pinref part="Q8" gate="G$1" pin="C"/>
<wire x1="106.68" y1="48.26" x2="101.6" y2="48.26" width="0.1524" layer="91"/>
<label x="102.1" y="48.76" size="1.778" layer="95"/>
</segment>
</net>
<net name="Q8_E" class="0">
<segment>
<pinref part="Q8" gate="G$1" pin="E"/>
<wire x1="119.38" y1="48.26" x2="124.46" y2="48.26" width="0.1524" layer="91"/>
<label x="124.96" y="48.76" size="1.778" layer="95"/>
</segment>
</net>
<net name="N$1" class="0">
<segment>
<pinref part="IC1" gate="A" pin="OUT"/>
<wire x1="38.1" y1="101.6" x2="43.18" y2="101.6" width="0.1524" layer="91"/>
</segment>
<segment>
<pinref part="R1" gate="G$1" pin="1"/>
<wire x1="55.88" y1="132.08" x2="55.88" y2="137.16" width="0.1524" layer="91"/>
</segment>
</net>
<net name="FB" class="0">
<segment>
<pinref part="R1" gate="G$1" pin="2"/>
<pinref part="IC1" gate="B" pin="+IN"/>
<wire x1="55.88" y1="121.92" x2="83.82" y2="121.92" width="0.1524" layer="91"/>
<wire x1="83.82" y1="121.92" x2="83.82" y2="93.98" width="0.1524" layer="91"/>
<label x="83.82" y="121.92" size="1.778" layer="95"/>
</segment>
</net>
<net name="GND" class="0">
<segment>
<pinref part="SUPPLY1" gate="1" pin="GND"/>
<pinref part="IC1" gate="A" pin="-IN"/>
<wire x1="55.88" y1="78.74" x2="55.88" y2="99.06" width="0.1524" layer="91"/>
<wire x1="55.88" y1="99.06" x2="22.86" y2="99.06" width="0.1524" layer="91"/>
</segment>
<segment>
<pinref part="IC1" gate="B" pin="-IN"/>
<wire x1="78.74" y1="93.98" x2="78.74" y2="91.44" width="0.1524" layer="91"/>
<label x="78.74" y="91.44" size="1.778" layer="95"/>
</segment>
</net>
</nets>
</sheet>
</sheets>
</schematic>
</drawing>
</eagle>
